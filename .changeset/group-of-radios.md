---
"@fudic/forms": patch
"@fudic/compiler": patch
---

A component can hold a group of radios. Put them in a `<fieldset>` and name it as its field, `shadowrootreferencetarget="group"`: to any `<form>` the component sends the one that is chosen, answers to `required`, to a reset and to being disabled, and `$value` gives the page the value chosen. Before, only a component with a single `<input>`, `<select>` or `<textarea>` did.

And `control=` goes on a group of radios: `<fieldset role="radiogroup" control=@order.shipping>`, with its radios inside, in a `@foreach` too. The one chosen is painted by the server.
