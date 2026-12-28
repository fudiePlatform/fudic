---
"@fudic/cloudflare": patch
---

A page that loads many modules deploys to Cloudflare. Its `Link` header was longer than a line of `_headers` can be, and `fudic build` stopped with `FUD1612`: now the header names the ones that fit, and the page asks for the rest itself.
