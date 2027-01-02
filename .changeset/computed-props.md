---
"@fudic/compiler": patch
---

A `computed` that reads a prop is worked out again when the prop changes. Before, it kept its first value for as long as the component lived, and the view that showed it went on showing that one. It follows the prop too when it reads it through a function or through another `computed`.
