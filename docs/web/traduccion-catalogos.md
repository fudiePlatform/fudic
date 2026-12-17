# Translating the Fudic website: fill the English catalogs

Brief for the agents of task 4.2 of [traduccion-Task.md](traduccion-Task.md). In English, because
the agents translate into English.

The `.fud` pages are ready, and `fudic translate` has written their catalogs. Now you write the
English. **You only edit the English catalog files of your batch**, nothing else.

Worktree root: `C:/Users/Home/Documents/Cursos 2026/fudic/.claude/worktrees/web-traducir-ingles`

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
python, node or any script. Do not run `pnpm` or `fudic`.

`web/apps/site/src/locales/en/routes/docs/i18n/urls.json` is finished: read it as the example.

## Rules of a translation

- **Same shape.** Keep every `<0>…</0>` / `<3/>` tag and every `{name}` hole of the source, the same
  numbers, each tag wrapping the matching words. You may move them to where English needs them.
  A translation that loses or adds a tag or a hole is thrown away by the build.
- **ICU escaping, as in the source.** A literal `{` or `}` is `'{'` / `'}'`, an apostrophe is `''`
  (so "it's" is written `it''s`), and a `<` before a digit is `'<'`. Copy plurals and selects
  (`{n, plural, one {…} other {…}}`) translating only their text.
- **Code stays code.** Text inside tags that are code (`<0>fudic.json</0>`, `<1>src/routes</1>`),
  identifiers, commands, file names, URLs, CLI output and diagnostic codes are not translated. A
  message that is a code block (several lines of code) keeps its code and line breaks (`\n`)
  exactly; translate only the Spanish comments and strings for the reader inside it.
- **Nothing to translate?** If the source is already English or is a name (Fudic, GitHub, MCP,
  Lighthouse), write it as is.
- **Style.** Plain, direct technical English, like the framework's own READMEs: short sentences,
  present tense, second person ("you"), no marketing. Translate the meaning, not word for word.
  Keep the HTML characters as they read: write `<a href="/about">`, never `&lt;`.

## Glossary: use these everywhere

página → page · ruta → route · componente → component · layout → layout · snippet → snippet ·
el compilador → the compiler · el navegador → the browser · el servidor → the server ·
hidratar / hidratación → hydrate / hydration · pintar (HTML) → render · la vista → the view ·
el `@code` → the `@code` · función de servidor → server function · contrato → contract ·
cadena (de middlewares) → chain · guía de estilos → style guide · la marca → the brand ·
hoja (CSS) → stylesheet · catálogo → catalog · mensaje → message · idioma → language ·
criterio → criterion · término → term · el workbench → the workbench · historial → history ·
aprobar → approve · diagnóstico → diagnostic · aviso → warning · build → build ·
capítulo → chapter · Documentación → Documentation · Tutoriales → Tutorials ·
En esta página → On this page · Anterior → Previous · Siguiente → Next · Copiar → Copy ·
Saltar al contenido → Skip to content · Tema oscuro → Dark theme · Idioma → Language ·
«Vienes de React» → "Coming from React" · Empezar con Fudic → Getting started with Fudic.

The names of the chapters and pages of the menu are translated once, in the menu snippet's
catalog; when a page repeats one (its `<h1>`, its `<title>`, a pager title), use the same English.

## Report

Reply with: the catalog files you filled, the number of messages, and any message you were unsure
about (file and source). Then stop.
