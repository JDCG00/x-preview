# Arquitectura y Tecnologías — `x-preview`

## 1. Visión general y decisiones de diseño
`x-preview` es una aplicación web autocontenida para previsualizar en tiempo real **posts, hilos y X Articles** con la estética y reglas de X.

Decisiones clave:
- **Binario único (~419 KB en release):** el frontend completo (`web/`) se embebe en tiempo de compilación mediante `include_str!` y se compila con `opt-level = "s"`, `lto = true` y `strip = true`.
- **Cero dependencias externas:** tanto el backend (Rust `std` puro) como el frontend (HTML/CSS/JS vanilla) prescinden de crates externos, `node_modules` o *bundlers*.
- **Por qué:** compilación offline en pocos segundos, consumo mínimo de RAM, superficie de ataque nula en cadena de suministro y despliegue trivial copiando un único ejecutable.

```mermaid
flowchart LR
  Client["Navegador (Escritorio / Móvil)"] -->|HTTP/1.1| Listener["TcpListener + thread::spawn (main.rs)"]
  Listener --> Parser["Parser HTTP acotado (http.rs)"]
  Parser --> Router["route_request()"]
  Router -->|Assets embebidos| Static["web/index.html, app.css, app.js"]
  Router -->|/api/drafts/*| Drafts["CRUD seguro .md (drafts.rs)"]
  Drafts --> Disk["Directorio --drafts (*.md)"]
```

---

## 2. Estructura del proyecto

```text
x-preview/
├── Cargo.toml          # Manifiesto Rust 2021 (sin [dependencies], perfil release optimizado)
├── README.md           # Guía de uso rápido y opciones CLI
├── AGENTS.md           # Reglas técnicas y de verificación para agentes
├── ARCHITECTURE.md     # Este documento
├── .gitignore          # Ignora /target y borradores locales
├── src/
│   ├── main.rs         # CLI, servidor TcpListener, concurrencia por hilo y enrutamiento
│   ├── http.rs         # Parser HTTP/1.1, builder HttpResponse y escape_json
│   └── drafts.rs       # Validación de nombres y CRUD de archivos .md en disco
└── web/
    ├── index.html      # Layout de dos paneles + pestañas móviles
    ├── app.css         # Temas de X (Lights Out / Dim / Claro), grid media y responsive
    └── app.js          # Estado, motor de corte 280 chars, Markdown, FileReader y API client
```

---

## 3. Arquitectura por capas

### Backend Rust (`src/`)
- **[src/main.rs](src/main.rs)**
  - **CLI (`parse_args`):** configura `Config { host, port, drafts_dir }` con valores seguros por defecto (`127.0.0.1:3456`, `./drafts`).
  - **Concurrencia:** `TcpListener::bind` acepta conexiones TCP y lanza un hilo ligero por petición (`thread::spawn`) compartiendo `drafts_dir` mediante `Arc<PathBuf>`. Cada socket aplica `IO_TIMEOUT` de `5s` en lectura y escritura.
  - **Enrutamiento (`route_request` / `handle_draft_item`):** función pura desacoplada del socket para facilitar el testeo unitario sin red.
- **[src/http.rs](src/http.rs)**
  - **Parser acotado (`parse_request`):** lee hasta `\r\n\r\n` con un máximo de `16 KB` para cabeceras y `2 MB` (`MAX_BODY_BYTES`) para cuerpo, preservando los bytes ya leídos tras las cabeceras y completando con `read_exact`.
  - **Respuestas (`HttpResponse`):** añade `X-Content-Type-Options: nosniff`, `Connection: close` y `Cache-Control: no-store` en respuestas JSON de `/api/*`.
  - **Serialización (`escape_json`):** escapa comillas, barras invertidas, saltos de línea y caracteres de control `< 0x20` sin depender de `serde`.
- **[src/drafts.rs](src/drafts.rs)**
  - **Validación (`is_valid_draft_name`):** exige extensión `.md`, longitud entre `4` y `100` caracteres y *stem* restringido a `[a-zA-Z0-9_-]`.
  - **Operaciones:** `list_drafts` (ordenado alfabéticamente; devuelve lista vacía si el directorio aún no existe), `read_draft`, `write_draft` (crea el directorio con `create_dir_all` si falta) y `delete_draft`.

### Contrato de API HTTP

| Método | Ruta | Cuerpo petición | Respuesta |
| --- | --- | --- | --- |
| `GET` | `/`, `/app.css`, `/app.js` | — | Assets estáticos embebidos (`200 OK`) |
| `GET` | `/api/health` | — | `{"ok":true}` |
| `GET` | `/api/drafts` | — | `{"drafts":["archivo.md", ...]}` |
| `GET` | `/api/drafts/<name>` | — | `{"name":"...","content":"..."}` |
| `POST` | `/api/drafts/<name>` | Texto UTF-8 (`text/plain`) | `{"saved":true,"name":"..."}` |
| `DELETE` | `/api/drafts/<name>` | — | `{"deleted":true,"name":"..."}` |

### Frontend (`web/`)
- **Estado y persistencia:** objeto `state` en [web/app.js](web/app.js) sincronizado en vivo con el DOM. El perfil mock (nombre, `@handle`, check verificado y avatar) se guarda en `localStorage` bajo `x_preview_profile_v1`.
- **Editor con números de línea (`updateLineNumbers`):** gutter lateral sincronizado con el scroll del `textarea`, que mide cada línea con un espejo oculto (`.line-measure`) para alinear el número de línea con el inicio de cada párrafo aunque haga *word-wrap*, y resalta la línea activa del cursor.
- **Motor de previsualización fiel a X:**
  - **Contador ponderado (`weightedLength`):** trata cualquier URL `https?://\S+` como `23` caracteres, igual que X.
  - **Corte *"Mostrar más"* (`applyCutoff`):** trunca exactamente a `280` caracteres ponderados sin partir palabras y coloca el botón `Mostrar más` inline sin `...` (permitiendo expandir/colapsar).
  - **Hilos:** divide por separadores `---` en líneas independientes, dibuja la línea vertical de hilo y calcula el contador individual (`i/N · chars/280`).
  - **X Articles:** renderiza Markdown (encabezados `H1–H3`, listas, citas, enlaces y bloques de código) en vista completa o como tarjeta del timeline con portada `5:2`.
  - **Imágenes locales (1–4) y avatar:** se leen en el navegador con `FileReader` (Data URLs) mediante selector, pegado o drag&drop, sin enviar binarios al servidor.
- **Responsive y compatibilidad LAN:**
  - En escritorio (`> 960px`): vista dividida Editor | Preview con selector `390px` / `600px`.
  - En móvil (`<= 960px`): pestañas `Editor | Preview` a pantalla completa, `font-size: 16px` en inputs/textarea para evitar auto-zoom en iOS y barra de borradores colapsable en `<= 640px`.
  - **Portapapeles:** usa `navigator.clipboard` en contextos seguros (`127.0.0.1`/HTTPS) y `fallbackCopyText` (`<textarea>` + `execCommand("copy")`) cuando se accede por HTTP en LAN.

---

## 4. Modelo de seguridad
Pensado para ejecución en `localhost` o red local confiable:
- **Exposición mínima:** escucha en `127.0.0.1` por defecto; `--host 0.0.0.0` debe usarse solo en LAN confiable o tras túnel SSH.
- **Sin autenticación:** la API `/api/drafts` no tiene login ni TLS propio; en redes compartidas conviene acceder vía túnel SSH (`ssh -L`).
- **Protección CSRF (`X-Requested-With`):** las operaciones de escritura/borrado (`POST` y `DELETE` en `/api/drafts/<name>`) exigen la cabecera `X-Requested-With: x-preview` (rechazando con `403 Forbidden` si falta), bloqueando peticiones *cross-site* silenciosas desde otras pestañas del navegador.
- **Cabecera CSP estricta (`Content-Security-Policy`):** todas las respuestas HTTP incluyen `default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'` además de `X-Content-Type-Options: nosniff`.
- **Anti *path traversal*:** `is_valid_draft_name` bloquea `/`, `\`, `..`, nombres ocultos (`.env.md`) y extensiones distintas de `.md`.
- **Anti XSS:** `escapeHtml` escapa `<`, `>`, `&`, `"` y `'` antes de aplicar formato Markdown o resaltar `@menciones`, `#hashtags` y URLs.
- **Límites de recursos:** cabeceras limitadas a `16 KB`, cuerpo a `2 MB` y timeouts de `5s` por socket.

### Pendientes de endurecimiento (uso en LAN)

No hay filtraciones de información sensible conocidas en el estado actual. Antes de exponer el servidor fuera de `127.0.0.1` (p. ej. con `--host 0.0.0.0`) quedan pendientes:

- **Validar `Host` y `Origin`:** rechazar cabeceras que no correspondan al listener local para mitigar *DNS rebinding* y peticiones *cross-origin*.
- **Autenticación:** la API no tiene token ni sesión; cualquier cliente con acceso a la IP y puerto puede leer, escribir y borrar borradores. Añadir token —o mantener el acceso solo por loopback o túnel SSH— antes de exponer en LAN.
- **Symlinks en `--drafts`:** rechazar o no seguir enlaces simbólicos al leer, escribir o borrar `.md` para evitar accesos fuera del directorio.
- **Límite de concurrencia:** acotar conexiones o hilos simultáneos para evitar agotar recursos con clientes lentos.
- **Errores genéricos:** no devolver `e.to_string()` de errores de E/S al cliente para no revelar rutas locales.
- **Parser y cabeceras:** rechazar `Transfer-Encoding` y `Content-Length` duplicados; añadir `Referrer-Policy: no-referrer` y `Permissions-Policy`.

---

## 5. Tecnologías usadas

| Capa | Tecnología | Uso |
| --- | --- | --- |
| Lenguaje backend | **Rust (edition 2021, `std`)** | CLI, concurrencia, E/S de archivos y servidor |
| Red / Protocolo | **TCP + HTTP/1.1 propio** | Parsing acotado y servicio de API + estáticos |
| Estructura UI | **HTML5** | Layout semántico y controles accesibles |
| Estilos | **CSS3 (Grid, Flexbox, Custom Properties)** | Temas de X, grid 1–4 imágenes y media queries |
| Lógica cliente | **JavaScript (ES6+ vanilla)** | Render en vivo, Markdown, FileReader y `fetch` |
| Iconografía | **SVG inline** | Iconos vectoriales fieles a X sin fuentes externas |
| Build y tests | **Cargo + `#[cfg(test)]`** | Compilación release y 8 tests unitarios |
| Verificación visual | **Chromium headless** | Capturas automatizadas en `1440×900` y `390×844` |

---

## 6. Tests y verificación
- **Tests unitarios (`cargo test`, 10 tests):**
  - `http::tests`: parseo `GET` con query string, `POST` con cuerpo y bytes sobrantes, rechazo de payload `> max_body_bytes` (`413`), escape JSON, búsqueda de cabeceras y emisión de `Content-Security-Policy`.
  - `drafts::tests`: validación de nombres válidos/inválidos (*path traversal*, extensiones, espacios) y ciclo completo CRUD en directorio temporal.
  - `tests` (`main.rs`): parseo de argumentos CLI (defaults y overrides), enrutamiento (`/`, `/api/health`, `404`) y protección CSRF (`403` sin `X-Requested-With: x-preview`, `200` con cabecera válida).
- **Build:** `cargo build --release` genera `target/release/x-preview`.
