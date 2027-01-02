---
"@fudic/cloudflare": patch
---

A page no longer misses its JavaScript while `fudic deploy` spreads over Cloudflare, nor one that was open before. The files with a hash in their name are kept for 30 days in a KV namespace, `<group>-files`, which the first deploy creates, and the Worker of any version gives the ones it does not have.
