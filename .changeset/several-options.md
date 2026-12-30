---
"@fudic/forms": patch
"@fudic/compiler": patch
---

A group of checkboxes can be one field of a form: `<fieldset data-choices control=@booking.extras>` holds the list of the ones ticked, in a `str[]`. In a component, `data-required` asks for one at least and `data-most` puts the rest out of use once there are that many.

A number that is only taken up and down is never empty with `data-least`, and what is marked with `data-off-at` is `inert` while the field holds that number, painted so by the server.
