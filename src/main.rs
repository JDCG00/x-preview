mod drafts;
mod http;

use drafts::DraftError;
use http::{escape_json, parse_request, HttpError, HttpRequest, HttpResponse};
use std::env;
use std::io;
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

const INDEX_HTML: &str = include_str!("../web/index.html");
const APP_CSS: &str = include_str!("../web/app.css");
const APP_JS: &str = include_str!("../web/app.js");
const MAX_BODY_BYTES: usize = 2 * 1024 * 1024;
const IO_TIMEOUT: Duration = Duration::from_secs(5);
const CSRF_HEADER_NAME: &str = "x-requested-with";
const CSRF_HEADER_VALUE: &str = "x-preview";

#[derive(Debug, PartialEq, Eq)]
struct Config {
    host: String,
    port: u16,
    drafts_dir: PathBuf,
}

enum CliAction {
    Run(Config),
    Help,
}

fn usage() -> &'static str {
    "x-preview — Localhost X post, thread, and article previewer\n\n\
     USAGE:\n  x-preview [OPTIONS]\n\n\
     OPTIONS:\n  \
       --port <n>       Listen port (default: 3456)\n  \
       --host <ip>      Listen host (default: 127.0.0.1)\n  \
       --drafts <dir>   Drafts directory (default: drafts)\n  \
       -h, --help       Show this help message\n"
}

fn parse_args<I: IntoIterator<Item = String>>(args: I) -> Result<CliAction, String> {
    let mut config = Config {
        host: "127.0.0.1".to_string(),
        port: 3456,
        drafts_dir: PathBuf::from("drafts"),
    };

    let mut iter = args.into_iter();
    let _program = iter.next();

    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "-h" | "--help" => return Ok(CliAction::Help),
            "--port" => {
                let val = iter
                    .next()
                    .ok_or_else(|| "missing value for --port".to_string())?;
                config.port = val
                    .parse::<u16>()
                    .map_err(|_| format!("invalid port number: {val}"))?;
            }
            "--host" => {
                config.host = iter
                    .next()
                    .ok_or_else(|| "missing value for --host".to_string())?;
            }
            "--drafts" => {
                let val = iter
                    .next()
                    .ok_or_else(|| "missing value for --drafts".to_string())?;
                config.drafts_dir = PathBuf::from(val);
            }
            other => return Err(format!("unknown argument: {other}")),
        }
    }

    Ok(CliAction::Run(config))
}

fn route_request(req: &HttpRequest, drafts_dir: &Path) -> HttpResponse {
    match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/") => HttpResponse::ok_static("text/html; charset=utf-8", INDEX_HTML),
        ("GET", "/app.css") => HttpResponse::ok_static("text/css; charset=utf-8", APP_CSS),
        ("GET", "/app.js") => {
            HttpResponse::ok_static("application/javascript; charset=utf-8", APP_JS)
        }
        ("GET", "/api/health") => HttpResponse::json(200, "OK", "{\"ok\":true}".to_string()),
        ("GET", "/api/drafts") => match drafts::list_drafts(drafts_dir) {
            Ok(names) => {
                let items: Vec<String> = names
                    .iter()
                    .map(|n| format!("\"{}\"", escape_json(n)))
                    .collect();
                HttpResponse::json(200, "OK", format!("{{\"drafts\":[{}]}}", items.join(",")))
            }
            Err(err) => HttpResponse::error_json(500, "Internal Server Error", &err.to_string()),
        },
        (_, path) if path.starts_with("/api/drafts/") => {
            let name = &path["/api/drafts/".len()..];
            handle_draft_item(req, drafts_dir, name)
        }
        _ => HttpResponse::error_json(404, "Not Found", "route not found"),
    }
}

fn has_valid_csrf_header(req: &HttpRequest) -> bool {
    req.header(CSRF_HEADER_NAME) == Some(CSRF_HEADER_VALUE)
}

fn handle_draft_item(req: &HttpRequest, drafts_dir: &Path, name: &str) -> HttpResponse {
    match req.method.as_str() {
        "GET" => match drafts::read_draft(drafts_dir, name) {
            Ok(content) => HttpResponse::json(
                200,
                "OK",
                format!(
                    "{{\"name\":\"{}\",\"content\":\"{}\"}}",
                    escape_json(name),
                    escape_json(&content)
                ),
            ),
            Err(err) => draft_error_response(err),
        },
        "POST" => {
            if !has_valid_csrf_header(req) {
                return HttpResponse::error_json(
                    403,
                    "Forbidden",
                    "missing required request header",
                );
            }
            let content = match std::str::from_utf8(&req.body) {
                Ok(text) => text,
                Err(_) => {
                    return HttpResponse::error_json(400, "Bad Request", "body must be valid utf-8")
                }
            };
            match drafts::write_draft(drafts_dir, name, content) {
                Ok(()) => HttpResponse::json(
                    200,
                    "OK",
                    format!("{{\"saved\":true,\"name\":\"{}\"}}", escape_json(name)),
                ),
                Err(err) => draft_error_response(err),
            }
        }
        "DELETE" => {
            if !has_valid_csrf_header(req) {
                return HttpResponse::error_json(
                    403,
                    "Forbidden",
                    "missing required request header",
                );
            }
            match drafts::delete_draft(drafts_dir, name) {
                Ok(()) => HttpResponse::json(
                    200,
                    "OK",
                    format!("{{\"deleted\":true,\"name\":\"{}\"}}", escape_json(name)),
                ),
                Err(err) => draft_error_response(err),
            }
        }
        _ => HttpResponse::error_json(405, "Method Not Allowed", "method not allowed"),
    }
}

fn draft_error_response(err: DraftError) -> HttpResponse {
    match err {
        DraftError::InvalidName => HttpResponse::error_json(400, "Bad Request", "invalid draft name"),
        DraftError::NotFound => HttpResponse::error_json(404, "Not Found", "draft not found"),
        DraftError::Io(e) => HttpResponse::error_json(500, "Internal Server Error", &e.to_string()),
    }
}

fn handle_connection(mut stream: TcpStream, drafts_dir: &Path) -> io::Result<()> {
    let _ = stream.set_read_timeout(Some(IO_TIMEOUT));
    let _ = stream.set_write_timeout(Some(IO_TIMEOUT));

    let response = match parse_request(&mut stream, MAX_BODY_BYTES) {
        Ok(req) => route_request(&req, drafts_dir),
        Err(HttpError::HeadersTooLarge) => {
            HttpResponse::error_json(431, "Request Header Fields Too Large", "headers too large")
        }
        Err(HttpError::PayloadTooLarge) => {
            HttpResponse::error_json(413, "Payload Too Large", "request body too large")
        }
        Err(HttpError::BadRequest(msg)) => HttpResponse::error_json(400, "Bad Request", msg),
        Err(HttpError::Io(_)) => return Ok(()),
    };

    response.write_to(&mut stream)
}

fn main() {
    let config = match parse_args(env::args()) {
        Ok(CliAction::Help) => {
            print!("{}", usage());
            return;
        }
        Ok(CliAction::Run(cfg)) => cfg,
        Err(err) => {
            eprintln!("Error: {err}\n\n{}", usage());
            std::process::exit(2);
        }
    };

    let addr = format!("{}:{}", config.host, config.port);
    let listener = match TcpListener::bind(&addr) {
        Ok(l) => l,
        Err(err) => {
            eprintln!("Failed to bind {addr}: {err}");
            std::process::exit(1);
        }
    };

    let drafts_dir = Arc::new(config.drafts_dir);
    println!("x-preview listening on http://{addr}");
    println!("Drafts directory: {}", drafts_dir.display());

    for incoming in listener.incoming() {
        match incoming {
            Ok(stream) => {
                let dir = Arc::clone(&drafts_dir);
                thread::spawn(move || {
                    let _ = handle_connection(stream, &dir);
                });
            }
            Err(err) => eprintln!("Accept error: {err}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_args_defaults_and_overrides() {
        let default_cfg = match parse_args(["x-preview".to_string()]).expect("defaults") {
            CliAction::Run(cfg) => cfg,
            CliAction::Help => panic!("unexpected help"),
        };
        assert_eq!(
            default_cfg,
            Config {
                host: "127.0.0.1".to_string(),
                port: 3456,
                drafts_dir: PathBuf::from("drafts"),
            }
        );

        let custom_cfg = match parse_args([
            "x-preview".to_string(),
            "--host".to_string(),
            "0.0.0.0".to_string(),
            "--port".to_string(),
            "8080".to_string(),
            "--drafts".to_string(),
            "./custom-drafts".to_string(),
        ])
        .expect("overrides")
        {
            CliAction::Run(cfg) => cfg,
            CliAction::Help => panic!("unexpected help"),
        };
        assert_eq!(custom_cfg.host, "0.0.0.0");
        assert_eq!(custom_cfg.port, 8080);
        assert_eq!(custom_cfg.drafts_dir, PathBuf::from("./custom-drafts"));
    }

    #[test]
    fn test_route_health_and_static() {
        let drafts_dir = PathBuf::from("nonexistent_test_dir");

        let health_req = HttpRequest {
            method: "GET".to_string(),
            path: "/api/health".to_string(),
            headers: Vec::new(),
            body: Vec::new(),
        };
        let health_res = route_request(&health_req, &drafts_dir);
        assert_eq!(health_res.status_code, 200);
        assert_eq!(health_res.body, b"{\"ok\":true}");

        let index_req = HttpRequest {
            method: "GET".to_string(),
            path: "/".to_string(),
            headers: Vec::new(),
            body: Vec::new(),
        };
        let index_res = route_request(&index_req, &drafts_dir);
        assert_eq!(index_res.status_code, 200);
        assert_eq!(index_res.content_type, "text/html; charset=utf-8");

        let missing_req = HttpRequest {
            method: "GET".to_string(),
            path: "/nope".to_string(),
            headers: Vec::new(),
            body: Vec::new(),
        };
        let missing_res = route_request(&missing_req, &drafts_dir);
        assert_eq!(missing_res.status_code, 404);
    }

    #[test]
    fn test_csrf_protection_on_post_and_delete() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("system time")
            .as_nanos();
        let drafts_dir = std::env::temp_dir().join(format!(
            "x_preview_csrf_{}_{}",
            std::process::id(),
            nanos
        ));

        let post_no_csrf = HttpRequest {
            method: "POST".to_string(),
            path: "/api/drafts/csrf.md".to_string(),
            headers: Vec::new(),
            body: b"hola".to_vec(),
        };
        assert_eq!(route_request(&post_no_csrf, &drafts_dir).status_code, 403);

        let post_with_csrf = HttpRequest {
            method: "POST".to_string(),
            path: "/api/drafts/csrf.md".to_string(),
            headers: vec![("x-requested-with".to_string(), "x-preview".to_string())],
            body: b"hola".to_vec(),
        };
        assert_eq!(route_request(&post_with_csrf, &drafts_dir).status_code, 200);

        let delete_no_csrf = HttpRequest {
            method: "DELETE".to_string(),
            path: "/api/drafts/csrf.md".to_string(),
            headers: Vec::new(),
            body: Vec::new(),
        };
        assert_eq!(route_request(&delete_no_csrf, &drafts_dir).status_code, 403);

        let delete_with_csrf = HttpRequest {
            method: "DELETE".to_string(),
            path: "/api/drafts/csrf.md".to_string(),
            headers: vec![("x-requested-with".to_string(), "x-preview".to_string())],
            body: Vec::new(),
        };
        assert_eq!(
            route_request(&delete_with_csrf, &drafts_dir).status_code,
            200
        );

        let _ = std::fs::remove_dir_all(&drafts_dir);
    }
}
