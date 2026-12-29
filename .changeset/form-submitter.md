---
"@fudic/forms": patch
---

A component that sends its form says `formassociated="submit"` on its root template. The form gets a native button nobody sees, so Enter sends it too, and a press on the component presses it, with no code of yours. A `form` on the host names the form it sends when it is not inside it, and `data-off` keeps it from sending.
