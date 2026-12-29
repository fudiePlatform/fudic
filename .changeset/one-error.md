---
"@fudic/compiler": patch
"@fudic/forms": patch
"@fudic/diagnostics": patch
---

A component needs a single element for the error of its field: `<p error=@ctrl>@error</p>`. With a control, it says what its form says; without one, what the page says, and what the browser finds. Before, writing anything inside an `error=` was `FUD0599`, and it took two elements.
