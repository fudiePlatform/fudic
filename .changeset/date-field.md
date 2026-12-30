---
"@fudic/forms": patch
"@fudic/compiler": patch
---

A field of a form declared as `date` works in `<input type="date">`, `month` and `datetime-local`: it holds a `Date`, or `null` when it is empty, and shows the one the form brings. It held the text of the field, and a date that came in the form was not painted. A `str` still holds the text.
