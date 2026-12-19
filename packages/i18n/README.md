# @fudic/i18n

Translations for fudic. The text a page paints is translated at build time: every
module is compiled once per locale with its text already inside, so a page without JavaScript
stays without JavaScript, and the browser downloads only its own language.

## Declare the locales

```jsonc
// fudic.json
{ "kind": "app", "locales": ["es", "en"], "site": "https://example.com" }
```

The first locale is the default one, and the language the code is written in unless
`sourceLocale` names another: `"locales": ["en", "es"], "sourceLocale": "es"` is an app written in
Spanish whose default language is English. With two or more, every route is served at the root
in the first locale (`/about`) and under its prefix in the others (`/en/about`), with no redirect.
Links that start with `/` get the prefix of the page they are on; one that names the root locale
(`/es/about`) is its URL without it (`/about`), which is how a language switcher is written. A
language's home has no trailing slash: `/en`.

`"prefixFirstLocale": true` gives the first locale its prefix too (`/es/about`): then `/` or a page
asked without a prefix redirects to the best match of `Accept-Language`.

Every page carries its `canonical` and one `hreflang` link per locale, plus `x-default` on the
page without a prefix, all as absolute URLs: a page writes no `canonical` of its own. `site` is the
origin they are written on; a build in two or more locales requires it. `pnpm dev` uses the
origin of each request instead. An absolute link to `site` gets its prefix too.

## Extract and translate

Text nodes, the translatable attributes (`title`, `alt`, `placeholder`, `aria-label`…) and
`<meta name="description">` are messages with nothing to mark. The `<meta>` HTML does not know,
like Open Graph's, are named once in `fudic.json` (`fudic add i18n` writes Open Graph's and
Twitter's):

```jsonc
"i18nMeta": { "text": ["og:title", "og:description"], "url": ["og:url"] }
```

`text` ones are translated; the URL of `url` ones gets the language like a link.

Where the compiler cannot tell text from a value — a prop, an argument of `@render`, `@code`, a
`.ts` module — wrap it in `t()`. A `.fud` calls it without importing it, `@t("…")` anywhere in
the view, and a file that declares a `t` of its own keeps it:

```html
<app-card .title=@t("Acerca de")></app-card>
```

```ts
import { t } from '@fudic/i18n';
const greeting = t('Hola {name}', { name: user.name });
```

Add the command to the app and run it:

```json
{ "scripts": { "translate": "fudic translate" } }
```

```sh
pnpm translate
```

It writes one folder per locale, with one file per component, route or module —
`src/locales/en/components/app-card.json` — so a team touching different components never meets
in a catalog. It reports what is missing.
Fill in `translation`; when a source text changes, its old translation stays with a `review`
field until you delete it. `pnpm dev`, `pnpm build` and `pnpm preview` only read the catalogs: a
missing translation shows the original text.

Messages use a subset of ICU: `{name}`, `{n, plural, one {…} other {…}}` (with `=N` and `#`) and
`{x, select, …}`. Inline elements appear as `<0>…</0>`; move them, do not rewrite them.

## Format with pipes

Pipes are not part of this package: formatting a value is not translating a page, and every app
has a locale. The presets, `format` and `locale` are `@fudic/core`'s; see its README.
