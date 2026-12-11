use std::fmt;
use std::io::{self, Read, Write};

const MAX_HEADER_BYTES: usize = 16 * 1024;
const CSP_HEADER: &str = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

#[derive(Debug, PartialEq, Eq)]
pub struct HttpRequest {
    pub method: String,
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl HttpRequest {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }
}

#[derive(Debug)]
pub struct HttpResponse {
    pub status_code: u16,
    pub status_text: &'static str,
    pub content_type: &'static str,
    pub cache_control: Option<&'static str>,
    pub body: Vec<u8>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum HttpError {
    BadRequest(&'static str),
    HeadersTooLarge,
    PayloadTooLarge,
    Io(String),
}

impl fmt::Display for HttpError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            HttpError::BadRequest(msg) => write!(f, "bad request: {msg}"),
            HttpError::HeadersTooLarge => write!(f, "request headers too large"),
            HttpError::PayloadTooLarge => write!(f, "request body too large"),
            HttpError::Io(msg) => write!(f, "i/o error: {msg}"),
        }
    }
}

impl From<io::Error> for HttpError {
    fn from(err: io::Error) -> Self {
        HttpError::Io(err.to_string())
    }
}

impl HttpResponse {
    pub fn ok_static(content_type: &'static str, body: &str) -> Self {
        Self {
            status_code: 200,
            status_text: "OK",
            content_type,
            cache_control: None,
            body: body.as_bytes().to_vec(),
        }
    }

    pub fn json(status_code: u16, status_text: &'static str, json_body: String) -> Self {
        Self {
            status_code,
            status_text,
            content_type: "application/json; charset=utf-8",
            cache_control: Some("no-store"),
            body: json_body.into_bytes(),
        }
    }

    pub fn error_json(status_code: u16, status_text: &'static str, msg: &str) -> Self {
        let body = format!("{{\"error\":\"{}\"}}", escape_json(msg));
        Self::json(status_code, status_text, body)
    }

    pub fn write_to<W: Write>(&self, writer: &mut W) -> io::Result<()> {
        write!(
            writer,
            "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: {}\r\nConnection: close\r\n",
            self.status_code,
            self.status_text,
            self.content_type,
            self.body.len(),
            CSP_HEADER
        )?;
        if let Some(cache) = self.cache_control {
            write!(writer, "Cache-Control: {cache}\r\n")?;
        }
        writer.write_all(b"\r\n")?;
        writer.write_all(&self.body)?;
        writer.flush()
    }
}

/// Parses an HTTP/1.1 request with bounded header and body sizes.
pub fn parse_request<R: Read>(
    reader: &mut R,
    max_body_bytes: usize,
) -> Result<HttpRequest, HttpError> {
    let mut buffer = Vec::with_capacity(1024);
    let mut chunk = [0u8; 1024];

    let header_end = loop {
        if let Some(pos) = find_header_end(&buffer) {
            break pos;
        }
        if buffer.len() >= MAX_HEADER_BYTES {
            return Err(HttpError::HeadersTooLarge);
        }
        let n = reader.read(&mut chunk)?;
        if n == 0 {
            if buffer.is_empty() {
                return Err(HttpError::BadRequest("empty request"));
            }
            return Err(HttpError::BadRequest("incomplete headers"));
        }
        if buffer.len() + n > MAX_HEADER_BYTES {
            return Err(HttpError::HeadersTooLarge);
        }
        buffer.extend_from_slice(&chunk[..n]);
    };

    let header_bytes = &buffer[..header_end];
    let header_str = std::str::from_utf8(header_bytes)
        .map_err(|_| HttpError::BadRequest("invalid utf-8 headers"))?;

    let mut lines = header_str.split("\r\n");
    let request_line = lines
        .next()
        .ok_or(HttpError::BadRequest("missing request line"))?;
    let mut parts = request_line.split_whitespace();
    let method = parts
        .next()
        .ok_or(HttpError::BadRequest("missing method"))?
        .to_string();
    let raw_target = parts
        .next()
        .ok_or(HttpError::BadRequest("missing target"))?;
    let _version = parts
        .next()
        .ok_or(HttpError::BadRequest("missing http version"))?;

    let path = raw_target.split('?').next().unwrap_or("/").to_string();

    let mut content_length: usize = 0;
    let mut headers = Vec::new();
    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            let trimmed_name = name.trim();
            let trimmed_value = value.trim();
            if trimmed_name.eq_ignore_ascii_case("content-length") {
                content_length = trimmed_value
                    .parse::<usize>()
                    .map_err(|_| HttpError::BadRequest("invalid content-length"))?;
            }
            headers.push((trimmed_name.to_ascii_lowercase(), trimmed_value.to_string()));
        }
    }

    if content_length > max_body_bytes {
        return Err(HttpError::PayloadTooLarge);
    }

    let body_start = header_end + 4;
    let leftover = &buffer[body_start..];
    let mut body = Vec::with_capacity(content_length);

    if leftover.len() >= content_length {
        body.extend_from_slice(&leftover[..content_length]);
    } else {
        body.extend_from_slice(leftover);
        let remaining = content_length - leftover.len();
        let start_len = body.len();
        body.resize(start_len + remaining, 0);
        reader
            .read_exact(&mut body[start_len..])
            .map_err(|e| HttpError::Io(e.to_string()))?;
    }

    Ok(HttpRequest {
        method,
        path,
        headers,
        body,
    })
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n")
}

/// Escapes a string so it can be safely embedded inside a JSON string literal.
pub fn escape_json(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                use std::fmt::Write as _;
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn test_parse_get_request_with_query() {
        let raw = b"GET /api/drafts?foo=bar HTTP/1.1\r\nHost: localhost\r\n\r\n";
        let mut cursor = Cursor::new(&raw[..]);
        let req = parse_request(&mut cursor, 1024).expect("valid GET request");
        assert_eq!(req.method, "GET");
        assert_eq!(req.path, "/api/drafts");
        assert!(req.body.is_empty());
    }

    #[test]
    fn test_parse_post_with_body_and_leftover_bytes() {
        let raw = b"POST /api/drafts/test.md HTTP/1.1\r\nHost: localhost\r\nContent-Length: 11\r\n\r\nhello world";
        let mut cursor = Cursor::new(&raw[..]);
        let req = parse_request(&mut cursor, 1024).expect("valid POST request");
        assert_eq!(req.method, "POST");
        assert_eq!(req.path, "/api/drafts/test.md");
        assert_eq!(req.body, b"hello world");
    }

    #[test]
    fn test_reject_oversized_body() {
        let raw = b"POST /api/drafts/test.md HTTP/1.1\r\nContent-Length: 2048\r\n\r\n";
        let mut cursor = Cursor::new(&raw[..]);
        let err = parse_request(&mut cursor, 1024).unwrap_err();
        assert_eq!(err, HttpError::PayloadTooLarge);
    }

    #[test]
    fn test_escape_json_special_chars() {
        let input = "line1\nline2\t\"quoted\"\\slash\x08";
        let escaped = escape_json(input);
        assert_eq!(escaped, "line1\\nline2\\t\\\"quoted\\\"\\\\slash\\u0008");
    }

    #[test]
    fn test_response_includes_csp_and_request_header_lookup() {
        let raw = b"POST /api/drafts/test.md HTTP/1.1\r\nX-Requested-With: x-preview\r\nContent-Length: 2\r\n\r\nok";
        let mut cursor = Cursor::new(&raw[..]);
        let req = parse_request(&mut cursor, 1024).expect("valid POST");
        assert_eq!(req.header("x-requested-with"), Some("x-preview"));

        let res = HttpResponse::ok_static("text/plain", "hi");
        let mut out = Vec::new();
        res.write_to(&mut out).expect("write response");
        let text = String::from_utf8(out).expect("utf8 response");
        assert!(text.contains("Content-Security-Policy: default-src 'self'"));
        assert!(text.contains("X-Content-Type-Options: nosniff"));
    }
}
