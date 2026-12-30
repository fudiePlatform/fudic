---
"@fudic/api": patch
"@fudic/compiler": patch
"@fudic/forms": patch
"@fudic/vite": patch
"@fudic/typecheck": patch
"@fudic/language-server": patch
"@fudic/testing": patch
"@fudic/mcp": patch
---

A page that edits something arrives with its form filled. Write `form personForm` under `load` in its `.fudapi` and return the value from the handler, `{ personForm: person }`: the page needs no code, and its components get the values too.

When `load` returns something else, give it to the form in the `@code` of the page: `personForm.$set(data.person)`, or `$patch` with some fields. The server now runs that line. Before, it skipped it and painted the form empty.

Both ways the values are in the HTML, so they show without JavaScript, and `$reset()` goes back to them. Each request has its own. A password is not painted.
