---
"@fudic/compiler": patch
---

A field with `control=` and its own `aria-describedby` keeps it: a screen reader now reads your hint and then the error. Before, the error's description replaced yours.
