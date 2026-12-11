# x-preview

Previsualizador local para **posts, hilos y X Articles** escrito en **Rust puro** (cero dependencias externas, binario único con la interfaz web embebida).

## Características
- **3 modos:** Post individual (con simulador de corte *"Mostrar más"* y grid de 1–4 imágenes), Hilo (separado por `---` y contador por tuit) y X Article (portada 5:2, tarjeta del timeline y lectura completa en Markdown).
- **Fidelidad visual de X:** temas Claro, Dim (`#15202B`) y Lights Out (`#000000`); anchos reales de móvil (`390px`) y escritorio (`600px`); perfil editable guardado en `localStorage`.
- **Higiene de contenido:** contador ponderado de X (URLs = 23 chars) y avisos discretos si se incluyen `#hashtags` o enlaces externos en el post principal.
- **Borradores en Markdown:** lee, guarda y elimina `.md` locales directamente desde el navegador.

## Compilación y ejecución

### Compilar y ejecutar
```bash
cargo test
cargo build --release
./target/release/x-preview
```
Por defecto sirve en `http://127.0.0.1:3456` y usa la carpeta `./drafts`.

### Usar una carpeta externa de borradores
Puedes indicar cualquier directorio para leer y guardar tus archivos `.md`:
```bash
cargo run --release -- --drafts ./mis-borradores
```

### Opciones CLI
- `--port <n>` — Puerto de escucha (por defecto `3456`)
- `--host <ip>` — Dirección de escucha (por defecto `127.0.0.1`)
- `--drafts <dir>` — Directorio de borradores `.md` (por defecto `drafts`)
- `-h`, `--help` — Muestra la ayuda

## Documentación técnica
- [ARCHITECTURE.md](ARCHITECTURE.md) — Arquitectura, estructura de archivos, contrato HTTP, seguridad y tecnologías usadas.
- [AGENTS.md](AGENTS.md) — Reglas técnicas y comandos de verificación para agentes.
