---
"@fudic/forms": patch
"@fudic/dom": patch
"@fudic/compiler": patch
---

What is written in the field of a component without a control stays when the component is painted again, and when it was written before its code came. The view gives such a field the value it starts with: only a different one replaces what is written, and a reset goes back to it. In a field with `control=` and `value=`, the control decides.
