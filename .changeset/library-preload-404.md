---
"@fudic/vite": patch
---

A page that uses a component of a library with a form no longer asks for files that are not there. They loaded right afterwards, but each one left a 404 in the console.
