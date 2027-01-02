---
"@fudic/compiler": patch
---

A component with an optional signal prop (`open?: Signal<boolean>`) works when nobody gives it one. It failed as it came up, and answered to nothing.
