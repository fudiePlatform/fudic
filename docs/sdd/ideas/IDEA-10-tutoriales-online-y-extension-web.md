# IDEA-10: los tutoriales, online, y Fudic en el navegador

**Aparcada por Pedro el 2026-12-28.** Se retoma cuando él lo diga.

## 1. Qué se quiere

Que cada uno de los 80 tutoriales se pueda abrir y tocar online. **La extensión de Fudic es la prioridad:**
sin ella el desarrollador sale corriendo. Quien lo prueba paga lo suyo si hace falta; no es cosa nuestra.

## 2. Lo que se sabe, sitio a sitio

| Sitio | Dónde corre | La extensión | Estado |
|---|---|---|---|
| **Codespaces** | Una máquina de GitHub | La de hoy, instalada sola | Montado y probado; sin botón en la web |
| **StackBlitz** | Dentro del navegador | La de hoy, no: necesita Node y binarios nativos | La app corre; falta el editor (§4) |
| **CodeSandbox** | Una máquina Linux suya | En principio la de hoy, desde Open VSX, donde aún no está | Sin probar |
| **Demos en Cloudflare** | — | — | Descartadas por Pedro |

## 3. Codespaces: hecho, y aparcado

- `.github/scripts/codespaces-branch.mjs` genera la rama `codespaces`: los tutoriales solos y un Dev Container
  por cada uno. `.github/workflows/codespaces.yml` la publica cuando cambia un tutorial y antes arranca tres
  contenedores. En `main` no se repite nada.
- El enlace de cada tutorial, con su `<slug>`:
  `https://codespaces.new/fudiePlatform/fudic/tree/codespaces?devcontainer_path=.devcontainer%2F<slug>%2Fdevcontainer.json&quickstart=1`
- Pedro lo abrió con `session` desde VS Code de escritorio: la extensión funciona entera.
- **Sin resolver:** en sus navegadores (Chrome, incógnito y Edge) el editor carga y se queda en «Desconectado.
  Intentando reconectar…», sin archivos. Le pasa desde hace tiempo con cualquier Codespace. Descartados el
  perfil de Chrome, el proxy, el antivirus, los certificados y los WebSockets en general. Falta probar con
  la conexión del móvil y desde otro ordenador.
- **Para terminarlo:** el botón en los tutoriales, puesto en un solo sitio.

## 4. StackBlitz: el editor, nuestro

Probado el 2026-12-28: `first-app` arranca en StackBlitz sin cuenta y enseña su página en 59 s, con Vite,
Rolldown y `oxc-parser` en WASM. Era lo que faltaba por confirmar en
[los tutoriales, §5.1](../../web/tutorial/README.md). `session` arrancó el servidor, pero no se llegó a ver su
página. Hace falta:

- **Enviarle los ficheros** con un `POST` a `https://stackblitz.com/run`. El enlace a la carpeta de GitHub no
  sirve: a los 100 s seguía clonando el repo.
- **Instalar con pnpm**, con `stackblitz.startCommand` en el `package.json` enviado: su npm 10 no instala
  Vitest 4.
- **Quitar `frame-ancestors 'none'`** y poner `Cross-Origin-Resource-Policy: cross-origin`, solo en la copia
  enviada: si no, la vista previa sale vacía.
- **Traer la fuente aparte**: por `POST` solo viaja texto. En la prueba, el comando de arranque la baja de GitHub.
- Al arrancar sale `fudic: dev's start failed: SystemError`. La página se sirve igual; falta saber qué es.

Su editor no tiene panel de extensiones y su documentación no dice cómo añadir una. Por eso la propuesta es
**que el editor sea nuestro**, en cada tutorial de fudic.dev: a la izquierda, Monaco con la inteligencia de
Fudic; a la derecha, la app en StackBlitz, incrustada solo como vista previa, a la que se le mandan los
cambios con `applyFsDiff` de su SDK.

## 5. Una extensión web pequeña

Es la misma pieza que §4: el servidor de lenguaje de Fudic en el navegador. Serviría para los tutoriales,
para `vscode.dev` y `github.dev`, y para un playground. En dos pasos:

1. **Lo pequeño:** colores, errores del compilador al escribir y snippets. Las gramáticas ya existen.
2. **Lo grande:** autocompletado con tipos y la ayuda al pasar el ratón. Hay que llevar TypeScript al navegador.

Hoy usan Node o un binario nativo partes de `compiler`, `typecheck`, `language-server`, `spec` y `formatter`.

## 6. Por comprobar antes de decidir

- Si incrustar StackBlitz es gratis para un proyecto abierto: su documentación no lo dice.
- Si vale que la app tarde cerca de un minuto y vaya bien solo en Chrome y Edge de escritorio (Firefox y
  Safari, en beta).
- De CodeSandbox: si la extensión puede venir ya instalada, si pide cuenta, quién paga la máquina y si un
  enlace abre un solo tutorial. Su web rechaza las consultas automáticas: hay que mirarlo a mano.
