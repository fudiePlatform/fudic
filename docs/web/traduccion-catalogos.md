# Translating the Fudic website: fill the English catalogs

Brief for the agents of task 5.2 of [traduccion-Task.md](traduccion-Task.md). In English, because
the agents translate into English.

The `.fud` pages are ready, and `fudic translate` has written their catalogs. Now you write the
English. **You only edit the English catalog files of your batch**, nothing else.

Worktree root: `C:/Users/Home/Documents/Cursos 2026/fudic/.claude/worktrees/web-traducir-ingles`

## The goal: an English page, not a translated catalog

The website must read as if a native technical writer had written it in English. A catalog cuts a
page into small messages, often half a sentence around a tag; translating them one by one, in
isolation, gives a literal, stiff text. So **you translate pages, not messages**:

1. **Read the whole page first.** Open the `.fud` source of the catalog (its `where` field) and read
   it top to bottom in Spanish, so you know what the page explains, to whom, and in what order.
   If it is part of a chapter, skim the previous and next page of the chapter (its pager names
   them) so that terms and tone match.
2. **Write the English as an author would.** For each paragraph, list item or heading, think of
   how an English technical writer would say it: reorder the sentence, split or join clauses, drop
   Spanish turns of phrase («así que», «lo que», «de serie») that do not belong in English, use the
   idiomatic verb. Keep the meaning and every technical fact exactly; never add or drop content.
3. **Then fit it into the messages.** Each message gets its part of that English text, with its
   tags and holes (see the rules below). Consecutive messages must read as one flowing text.
4. **Read it back in English.** When the catalog of a page is filled, read the `translation`
   fields in order (`at` is the order on the page), without looking at the Spanish, as an English
   reader would. Fix anything that sounds translated, any term that is not the one in the
   glossary, any heading that differs from the menu name of that page.

## Where the catalogs are

Each source file has one catalog file per language, under its app:
`web/apps/<app>/src/routes/docs/i18n/urls.fud` → `web/apps/<app>/src/locales/en/routes/docs/i18n/urls.json`.
A file of the `@web/ui` library is translated inside each app that uses it:
`web/libs/ui/src/snippets/site.fud` → `web/apps/<app>/src/locales/en/libs/ui/src/snippets/site.json`
(for site, mcp and tutorials alike).

A catalog looks like this:

```json
{
  "routes/docs/i18n/urls.fud": {
    "e84947b6": {
      "source": "Un enlace que empieza por <0>/</0> recibe el prefijo …",
      "where": "src/routes/docs/i18n/urls.fud",
      "at": 18
    }
  }
}
```

For every entry, add `"translation": "…"` right after `"source"`, with the English text. Keep
`source`, `where`, `at`, `holes` and the keys exactly as they are; do not add, remove or reorder
entries. Write the file back with the Write tool (2-space indentation, as it is). Never use sed,
python, node or any script. Do not run `pnpm` or `fudic`: other agents write catalogs at the same
time, and `fudic translate` rewrites all of them.

`web/apps/site/src/locales/en/routes/docs/i18n/urls.json` is finished: read it first, as the
example of the tone.

## Rules of a translation

- **Same shape.** Keep every `<0>…</0>` / `<3/>` tag and every `{name}` hole of the source, the same
  numbers, each tag wrapping the matching words. You may move them to where English needs them.
  A translation that loses or adds a tag or a hole is thrown away by the build.
- **ICU escaping, as in the source.** A literal `{` or `}` is `'{'` / `'}'`, and a `<` before a
  digit is `'<'`. An apostrophe before `{`, `}`, `#` or `<` opens a quoted run, so write it `''`
  there; anywhere else `it's` and `it''s` both render "it's". Copy plurals and selects
  (`{n, plural, one {…} other {…}}`) translating only their text.
- **Code stays code.** Text inside tags that are code (`<0>fudic.json</0>`, `<1>src/routes</1>`),
  identifiers, commands, file names, URLs, CLI output and diagnostic codes are not translated. A
  message that is a code block (several lines of code) keeps its code and line breaks (`\n`)
  exactly; translate only the Spanish comments and strings for the reader inside it.
- **Nothing to translate?** If the source is already English or is a name (Fudic, GitHub, MCP,
  Lighthouse), write it as is.
- **Style.** Plain, direct technical English, like the framework's own READMEs: short sentences,
  present tense, second person ("you"), no marketing. Keep the HTML characters as they read: write
  `<a href="/about">`, never `&lt;`. Typographic quotes «…» become "…".
- **Titles.** Headings and titles in sentence case ("Server functions", not "Server Functions").
  The `<title>` keeps its ` · Fudic` ending. A page whose title is a menu entry uses the menu name
  below, word for word, in its `<title>`, its `<h1>`, its `og:title` and any pager or link text
  that names it.

## Menu names: use these everywhere

The chapters and pages of the menu, fixed once. A page title, an `<h1>`, a pager title, a link to
a page or a mention of a chapter in running text use exactly these.

| Spanish | English |
|---|---|
| Documentación · Tutoriales · Referencia · La referencia | Documentation · Tutorials · Reference · The reference |
| Empezar con Fudic | Getting started with Fudic |
| Vienes de otro framework · Vienes de React / Angular / Vue / Web Components | Coming from another framework · Coming from React / Angular / Vue / Web Components |
| Arquitectura · Dónde se pinta · Cuándo despierta un componente · La frontera con el servidor | Architecture · Where it renders · When a component wakes up · The server boundary |
| El lenguaje .fud · Sintaxis de plantillas · Componentes · Rutas y layouts · Snippets | The .fud language · Template syntax · Components · Routes and layouts · Snippets |
| Expresiones y control de flujo · Atributos y propiedades · Eventos · ref y @raw | Expressions and control flow · Attributes and properties · Events · ref and @raw |
| Reactividad y ciclo de vida · Signals · Ciclo de vida · Hidratación | Reactivity and lifecycle · Signals · Lifecycle · Hydration |
| Estilos · El CSS de un componente · Hojas compartidas · La guía de estilos · La marca · Cómo llega el CSS | Styles · A component's CSS · Shared stylesheets · The style guide · The brand · How the CSS arrives |
| Servidor y datos · El contrato .fudapi · Tipos · Funciones de servidor · Middlewares y cadena · Reglas y patrones · Pipes · Sesión y cookies · El servidor | Server and data · The .fudapi contract · Types · Server functions · Middlewares and chains · Rules and patterns · Pipes · Session and cookies · The server |
| Páginas y rutas · Rutas por carpetas · Los datos de la página · Cuándo se pinta: los modos · La página de error | Pages and routes · Folder-based routes · The page's data · When it renders: the modes · The error page |
| Formularios · El formulario · Enlazar la vista · Validación y validez · Enviar al servidor · Resultado y error · Ficheros · Controles form-associated | Forms · The form · Binding the view · Validation and validity · Submitting to the server · Result and error · Files · Form-associated controls |
| Service Worker · Qué hace · Datos y páginas en caché · Render isomórfico · Las cabeceras del Service Worker | Service Worker · What it does · Cached data and pages · Isomorphic rendering · The Service Worker's headers |
| Internacionalización · Traducir una app · Textos en el código · Los catálogos · Idiomas y URLs | Internationalization · Translating an app · Text in code · Catalogs · Languages and URLs |
| Inyección de dependencias · Servicios · Dueños y subárboles · Servidor y navegador | Dependency injection · Services · Owners and subtrees · Server and browser |
| Rendimiento · Qué la hace rápida · Las cachés del navegador · Medir con Lighthouse | Performance · What makes it fast · The browser's caches · Measuring with Lighthouse |
| Seguridad · Lo que trae de serie · Las cabeceras · La CSP · HTML seguro | Security · What comes built in · The headers · The CSP · Safe HTML |
| Pruebas · Criterios · El workbench · Páginas y flujos · Tests unitarios · Historial y aprobación | Testing · Criteria · The workbench · Pages and flows · Unit tests · History and approval |
| Términos propios · Tus propios pasos · Preparar y actuar · Lo que comparten tus términos · Sustituir y compartir · Referencia de un término | Custom terms · Your own steps · Arrange and act · What your terms share · Replacing and sharing · A term's reference |
| Configuración · Estilos, idiomas y servidor · Diagnósticos · Lo que genera Fudic | Configuration · Styles, languages and server · Diagnostics · What Fudic generates |
| Plugin de Vite · El plugin · En desarrollo · El build y la preview | Vite plugin · The plugin · In development · Build and preview |
| Publicar · Publicar una app · Conectores · Escribir un conector | Deploying · Deploying an app · Connectors · Writing a connector |
| Editores · VS Code y compatibles · Escribir con el editor · Snippets, órdenes y ajustes · Otros editores | Editors · VS Code and compatible editors · Writing with the editor · Snippets, commands and settings · Other editors |
| Herramientas · La CLI · El formateador | Tools · The CLI · The formatter |
| MCP: Trabajar con el MCP · Qué es Fudic · Una conversación de principio a fin · Conectarlo · Desde un agente · Desde un chat · Por dentro · Las fases de una pieza · Aprobar, caducar y reabrir · Lo que genera la CLI · Las herramientas | Working with the MCP · What Fudic is · A conversation from start to finish · Connecting it · From an agent · From a chat · Under the hood · The phases of a piece · Approve, expire and reopen · What the CLI generates · The tools |
| Tutorials: Primeros pasos · Sintaxis de plantilla · Reactividad · Servidor · Proyecto y build · Tests · Agentes · Tutoriales de X | First steps · Template syntax · Reactivity · Server · Project and build · Tests · Agents · X tutorials |
| Principiante · Intermedio · Avanzado · pronto · Todas las categorías | Beginner · Intermediate · Advanced · soon · All categories |

## Glossary: use these everywhere

página → page · ruta → route · componente → component · layout → layout · snippet → snippet ·
el compilador → the compiler · el navegador → the browser · el servidor → the server ·
pintar (HTML) → render · pintarse en el servidor → server-render ·
hidratar / hidratación → hydrate / hydration · despertar (un componente) → wake up ·
la vista → the view · el `@code` → the `@code` · función de servidor → server function ·
contrato → contract · cadena (de middlewares) → chain · guía de estilos → style guide ·
la marca → the brand · hoja (CSS) → stylesheet · catálogo → catalog · mensaje → message ·
idioma → language · pieza (MCP) → piece · fase → phase · criterio → criterion · término → term ·
paso (de un término) → step · el workbench → the workbench · historial → history ·
aprobar / aprobación → approve / approval · caducar → expire · diagnóstico → diagnostic ·
aviso → warning · error → error · build → build · la preview → the preview ·
publicar (deploy) → deploy · conector → connector · capítulo → chapter ·
En esta página → On this page · Anterior → Previous · Siguiente → Next ·
Anterior y siguiente → Previous and next · Capítulos → Chapters · Copiar → Copy ·
Copiado → Copied · Saltar al contenido → Skip to content · Tema oscuro → Dark theme ·
Idioma → Language · Consejo / Importante / Nota → Tip / Important / Note ·
Pie de página → Footer · Principal → Main.

## Report

Reply with: the catalog files you filled, the number of messages, and any message you were unsure
about (file and source). Then stop.
