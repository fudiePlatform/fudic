# @fudic/guide

Fudic's style guide, the same one [fudic.dev](https://fudic.dev) uses: design tokens with a dark
mode and one stylesheet per element the browser styles. Each of those files is a **piece**, and
any piece can be extracted into your project and made your own while the rest keep coming from
this package.

**No brand inside.** The font, the favicon and the brand's tokens are your project's, not the
guide's: `fudic new` writes them into `src/brand/` (in a workspace, into the library `libs/brand`)
and the layout links them. `src/brand/tokens.css` names the colours, fonts and shapes that make
the brand, and comes after the guide's `tokens.css`: it overrides the tokens it names, and every
other one, including any the guide adds later, still comes from here. `--guide-font-sans` names `"Inter Tight"` and its metric fallback first and ends in the
system font, so a project that declares no font is drawn with the system's.

**The page gets all of it.** Every page of a project that depends on this package receives
`guide.css` — tokens, the document's reset and every piece — pruned to what the page uses. No
`<link>` to write: the dependency is enough. With `<link rel="stylesheet" href="fudic:css">` in the
layout's `<head>`, the guide and every sheet of the page are joined there into one stylesheet;
`fudic:css?inline` puts it inside the page.

**A component gets the pieces it names.** A shadow root sees only what it adopts, so a component
lists the pieces it needs, named after their files:

```html
<template shadowrootmode="open" shadowrootadoptedstylesheets="button input">
```

The editor adds a piece when you write its element, and warns both ways — a piece missing for an
element, and a piece that styles nothing. It never removes one for you: a script may create what
it styles.

**Changing it, piece by piece.** `fudic guide list` shows every file of the guide your project
receives and where each comes from. `fudic guide eject input tokens` copies those files (and the
icons their `url()`s name) into `src/guide/` and adds `"guide": { "pieces": "src/guide" }` to your
`fudic.json`; from then on your copy replaces this package's file of the same name, in the page
and in every component that adopts it. `fudic guide eject` with no names lets you choose from the
list, and `--all` copies every file. Extracting `guide.css` gives you the list of pieces: delete
an `@import` to drop a piece, add one to add a piece of your own. The editor can do the same from
the file of a piece.

**Icons.** Every `.svg` in `icons/` is an icon, named after its file. Draw it with `fud-icon`, of
`@fudic/ui`: `<fud-icon .name="close"></fud-icon>`. What is `currentColor` in the drawing takes the
colour of the text, and what has a colour of its own keeps it. The icons a page uses go inside it, or
in a sprite with `<link rel="preload" as="image" type="image/svg+xml" href="fudic:icons">` in the
`<head>` of the page or of its layout.

Where no element fits, your CSS reads the icon as a custom property, `--guide-icon-<name>`:

```css
.close { mask: var(--guide-icon-close) center / contain no-repeat; background: currentColor; }
@media (forced-colors: active) { .close { background: CanvasText; } }
```

A page carries only the icons it uses. Put your own in `src/guide/icons/`: one with a name of this
package replaces it, any other is added, and a prop of the global type `Icon` takes their names.
`fudic guide eject icons/close` copies one. This package brings only the ones its pieces and Fudic's
components need; it is not a collection.

In the tokens, every colour is `light-dark(light, dark)`, on `:root` in `tokens.css`; a zone of a
page forces a mode with `color-scheme: dark`. Pieces are plain CSS, written with the tokens.
