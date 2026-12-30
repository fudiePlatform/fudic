---
"@fudic/workbench": patch
---

A criterion no longer fails now and then with `FUD1508`, still waiting for `fudic-sw.js`. The browser asks for the script of the Service Worker on its own and may never say that it finished: the workbench does not wait for it any more.
