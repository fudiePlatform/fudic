# IDEA-09: el editor y el proyecto, con la misma versión de fudic

**Para antes de la 0.2.0.** Anotada el 2026-12-28.

La extensión se actualiza sola y lleva dentro su propio compilador; el proyecto fija el suyo. Con la
extensión en `0.2.0` y el proyecto en `0.1.0`, el editor puede dar por buena una sintaxis que el build
rechaza. Con `0.1.x` no pasa nada: no rompen.

Dos salidas: que la extensión use el servidor instalado en el proyecto, como ya hace con TypeScript, o que
avise cuando las versiones no coinciden. La primera quita el problema; la segunda solo lo cuenta.
