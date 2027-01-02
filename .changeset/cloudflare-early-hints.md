---
"@fudic/cloudflare": patch
---

On Cloudflare, the early hints of a page bring its JavaScript forward too. Cloudflare only takes from the `Link` header what is `rel=preload`, and fudic wrote the modules as `modulepreload`, so just the fonts and the styles got ahead. Now the modules every page starts with go as `preload`, and after them the rest that all the pages share. What only one page has is in its `<head>`, so an app with many pages no longer runs out of the 100 rules of `_headers` (`FUD1612`).
