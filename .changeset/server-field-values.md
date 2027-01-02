---
"@fudic/compiler": patch
"@fudic/forms": patch
"@fudic/ssr": patch
---

The server paints each field with the value its form declares: `alerts bool = true` arrives checked, instead of turning on when the page's scripts run. It works with `<input>`, `<select>` and `<textarea>`, also inside a component; a password is never written in the page.
