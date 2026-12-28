---
"@fudic/guide": patch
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

Icons in the style guide. Put an `.svg` in `src/guide/icons/` and use it by its name: in CSS, `mask: var(--guide-icon-close)`; in a component, through a prop of the new global type `Icon`. Each page carries only the icons it uses, in its own CSS. `fudic guide list`, `fudic guide eject icons/<name>`, `/_guide` and the editor know them all.

Every `.svg` already in that folder is now an icon, so it needs a `viewBox` and a name in lowercase (`FUD1641`). A global type `Icon` of your own has to change its name.
