---
"@fudic/forms": patch
"@fudic/compiler": patch
---

A text written one character in each input can be one field of a form: `<fieldset data-cells=@value control=@access.code>`, with `data-at` in each `<input>`, the place of its character. The server paints each one with its own, `$value` is the whole text, and half written it is too short.
