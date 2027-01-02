---
"@fudic/guide": patch
"@fudic/dom": patch
"@fudic/ssr": patch
"@fudic/workbench": patch
"@fudic/resolve": patch
"@fudic/diagnostics": patch
"@fudic/config": patch
"@fudic/compiler": patch
"@fudic/typecheck": patch
"@fudic/vite": patch
"@fudic/cli": patch
"@fudic/language-server": patch
"@fudic/mcp": patch
"fudic-vscode": patch
---

Icons in the style guide. Put an `.svg` in `src/guide/icons/` and use it by its name: with `fud-icon`, of `@fudic/ui`; in a component of yours, through a prop of the new global type `Icon`; in CSS, `mask: var(--guide-icon-close)`. Each page carries only the icons it uses, each drawing once: in its own CSS, or in a sprite the browser downloads, with `<link rel="preload" as="image" type="image/svg+xml" href="fudic:icons">` in the `<head>` of the page or of its layout. `fudic guide list`, `fudic guide eject icons/<name>`, `/_guide` and the editor know them all.

Every `.svg` already in that folder is now an icon, so it needs a `viewBox` and a name in lowercase (`FUD1641`). A global type `Icon` of your own has to change its name.
