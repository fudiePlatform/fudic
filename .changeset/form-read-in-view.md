---
"@fudic/forms": patch
"@fudic/core": patch
"@fudic/compiler": patch
---

A view that reads a field of a form the server has filled, as in `@if (person.country() === "pt")`, comes up in the browser with the values the page was painted with. Before, it came up as if the form were empty, and failed. It is also so when what fills the form is a component, with its props.
