---
"@fudic/forms": patch
"@fudic/compiler": patch
---

A field of a form can be a stretch: `<input type="range" data-ranges control=@search.price>` with another slider beside it is the list of the two, `[20, 80]`, and the first never goes past the second.

What a component shows of its field somewhere else is painted by the server too: the characters used, in the element with `data-count`, and where its sliders are or its colour, in the one with `data-shown`. The counter of a field with a control was empty until it was touched.
