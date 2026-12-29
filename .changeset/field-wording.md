---
"@fudic/forms": patch
---

A component of a form used without `control=` can say what is wrong with its field in the language of the page: give its element a `wording`, a function that reads the `validity` of the field and returns the text. Without it, the browser says it in its own language. The element also has `form`, as a native field.

When a form is sent and the page marks a field as wrong with `aria-invalid`, because the server said so, the focus goes to the first one, unless the user has gone somewhere else meanwhile.
