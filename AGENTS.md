# AGENTS.md — `x-preview`

## 1. Propósito y stack
`x-preview` es un previsualizador local para **posts, hilos y X Articles** escrito en **Rust puro (`edition = "2021"`, cero dependencias externas)**, con la interfaz web embebida en el binario mediante `include_str!`.

- **Regla de dependencias:** mantener `[dependencies]` vacío en [Cargo.toml](Cargo.toml) salvo decisión explícita.
- **Independencia:** este directorio es un proyecto autocontenido listo para tener su propio repositorio Git; no referenciar rutas ni lógica externa fuera de este repositorio.

## 2. Arquitectura y mapa de archivos
- [src/main.rs](src/main.rs) — CLI (`--port`, `--host`, `--drafts`, `--help`), servidor HTTP multihilo (`TcpListener` + `thread::spawn` con timeouts de 5s) y enrutamiento (`/`, `/app.css`, `/app.js`, `/api/health`, `/api/drafts`, `/api/drafts/<name>`).
- [src/http.rs](src/http.rs) — Parser HTTP/1.1 acotado (cabeceras máx. 16 KB, cuerpo máx. 2 MB), `HttpResponse` y `escape_json`.
- [src/drafts.rs](src/drafts.rs) — CRUD de `.md` locales con validación estricta `is_valid_draft_name`.
- [web/index.html](web/index.html), [web/app.css](web/app.css), [web/app.js](web/app.js) — UI responsive sin frameworks ni build steps externos.

## 3. Fidelidad de X y reglas de seguridad
- **Corte *"Mostrar más"*:** exactamente a 280 caracteres ponderados (URLs = 23 chars), sin partir palabras, inline y sin `...` (manteniendo `Mostrar menos` al expandir).
- **Layout de X:** `gap: 8px` entre avatar y texto; cabecera con icono de Grok + `···` y toggle opcional `Fijado`; barra de acciones con `Reply / Repost / Like / Views` (`flex: 1`) y `Bookmark + Share` agrupados a la derecha.
- **Responsive móvil (`<= 960px`):** pestañas `Editor | Preview`, cero scroll horizontal, `font-size: 16px` en inputs/textarea para evitar auto-zoom en iOS, gutter de números de línea alineado con *word-wrap* y fallback de portapapeles (`fallbackCopyText`) para HTTP en LAN.
- **Seguridad:** escapar siempre HTML (`escapeHtml`) antes de renderizar Markdown o resaltar menciones/URLs; mantener `is_valid_draft_name` (`[a-zA-Z0-9_-].md`) para bloquear *path traversal*, `127.0.0.1` como `--host` por defecto, protección CSRF (`X-Requested-With: x-preview` en `POST`/`DELETE`) y cabecera `Content-Security-Policy` estricta en [src/http.rs](src/http.rs).

## 4. Build, tests y verificación visual
```bash
cargo test
cargo build --release
./target/release/x-preview --drafts ./drafts
```
- Para exponer en LAN: añadir `--host 0.0.0.0`.
- Para verificar cambios de UI en Chromium headless, probar escritorio (`1440,900` en `/`) y móvil (`390,844` en `/` y `/?tab=preview`).
