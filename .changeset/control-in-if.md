---
"@fudic/compiler": patch
"@fudic/forms": patch
---

A field of a component can be inside an `@if`. Its `control=@ctrl` is bound when the control comes, or not at all if nobody gives one, instead of failing with "control is not a function"; and a field that goes away and comes back goes on answering to its form. A field given another control no longer writes in it the value of the one before.
