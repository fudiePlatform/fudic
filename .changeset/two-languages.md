---
"@fudic/vite": patch
"@fudic/api": patch
"@fudic/http": patch
"@fudic/forms": patch
---

In `fudic dev`, in an app with two languages, a function no longer answers 404 «has no implementation in src/server» once its page has been opened in the second one. The same goes for a rule that `runs remote`.

A message of a `.fudapi` whose translation changes is seen in `fudic dev` without a restart.

A page with code of its own, such as a `control` or an event, builds again in an app with two languages whose first one is served at the root.
