---
"@fudic/forms": patch
---

A file field fires `fudic:files` when its files change and it was not the user: its form was reset, or the page set its control. A component that lists them hears it with `@fudic:files=@show`.
