---
"@fudic/terms": patch
---

`min-height` and `min-width` pass in Firefox for an element of exactly that size. Firefox measures 16 pixels as 15.999999, and the criterion failed.
