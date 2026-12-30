---
"@fudic/cloudflare": patch
---

A page that loads many modules deploys to Cloudflare. Its `Link` header was longer than a line of `_headers` can be, and `fudic build` stopped with `FUD1612`: now each module takes a line of its own, all in one rule.
