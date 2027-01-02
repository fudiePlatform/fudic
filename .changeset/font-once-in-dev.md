---
"@fudic/vite": patch
---

In `fudic dev`, an app with a base of its own downloads each font it preloads once. The `Link` header named it without the base, so the browser asked for it twice.
