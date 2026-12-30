---
"@fudic/dom": patch
"@fudic/ssr": patch
"@fudic/core": patch
"@fudic/compiler": patch
"@fudic/testing": patch
---

What the user does while the page is still loading is not lost: a button pressed, a box ticked or a field written before the runtime arrives is kept, and its component hears it once. A page that hydrates carries the listener inside its `<head>` (0.6 kB compressed), so its policy has to let in an inline script: `'nonce-{nonce}'`, which `page.headers` has by default. A page with no state is as it was, without a byte of script.
