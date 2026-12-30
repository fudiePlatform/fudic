---
"@fudic/vite": patch
---

In `fudic dev`, a page that calls a function just declared in its `.fudapi` is checked again once the types of that function are written. Until then an error such as `FUD1152` could stay on the screen with nothing wrong.
