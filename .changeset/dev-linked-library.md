---
"@fudic/typecheck": patch
---

In `fudic dev`, a change in a component of a linked library, as those of a workspace are, reaches the pages that use it. A new slot or a new prop was an error until the server was restarted.
