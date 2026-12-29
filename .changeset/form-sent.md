---
"@fudic/forms": patch
---

A form says that it was sent: `$sent()` is true once the last send of `form:=` went well, until something changes or it is sent again. Emptying it with `$reset()` on `fudic:result` keeps it. A «saved» needs no signal of its own: `@(settings.$sent() ? "Saved." : "")`.
