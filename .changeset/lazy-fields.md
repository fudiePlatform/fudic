---
"@fudic/core": minor
---

A component marked `formassociated` no longer comes up when the page loads. It comes up as any other does, when it is touched, and also when its form is sent: the send waits for the fields nobody has touched, so all of them are checked and all of them travel. The same goes for a page with a `control` of its own.

A field that something outside names, describes or turns off (a `<label for>`, an `aria-*` attribute, a `<fieldset>`) still comes up on load, so a screen reader reads it well before anybody touches it.

To update: if your code reads a form without sending it, with `new FormData(form)`, read it in its `submit` instead. If a field used `onConnect` to run on load, it now runs when the field comes up.
