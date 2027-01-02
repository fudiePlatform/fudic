---
"@fudic/compiler": patch
---

An optional prop nobody gives is `undefined` in the functions of `@code` too, as its type says. After hydrating it was `null`, so `label !== undefined` was true with no label. A prop whose type may have a `null` keeps what it is given.
