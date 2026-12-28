---
"@fudic/cloudflare": patch
---

An app with files in `public/.well-known/` deploys to Cloudflare. When its home page had a `Link` header of its own, `fudic build` stopped with `FUD1612`.
