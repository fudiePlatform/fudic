---
"@fudic/forms": patch
"@fudic/compiler": patch
"@fudic/language-core": patch
---

A component marked `formassociated` works without `control=`: declare its `ctrl` as optional. Used that way it answers to any `<form>` as the native field in it does: its value goes under the host's `name`, `required` stops the form with the focus in the field, a reset puts it back, a `<fieldset disabled>` disables it, and the page hears its `change`. Before, the server failed with no control, and the form received nothing.

A component of a form that is moved to another place of the page goes on telling its form what it holds.

Enter in the field of a component sends its form, with a control and without one. The browser only does it for a field written straight in the form.
