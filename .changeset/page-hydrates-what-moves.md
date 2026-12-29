---
"@fudic/compiler": patch
"@fudic/ssr": patch
"@fudic/vite": patch
---

A page downloads the JavaScript of a component only when something in that page can change it. A component with no behaviour of its own came up as soon as another one used it: a dialog brought the code of its button, of the button's spinner and of the spinner's icon, though nobody ever changed them.
