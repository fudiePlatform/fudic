---
"@fudic/forms": patch
"@fudic/compiler": patch
---

A component can hold a group of radios. Put them in a `<fieldset>` and name it as its field, `shadowrootreferencetarget="group"`: to any `<form>` the component sends the one that is chosen, answers to `required`, to a reset and to being disabled, and `$value` gives the page the value chosen. Before, only a component with a single `<input>`, `<select>` or `<textarea>` did. And radios bound with `control=` inside a `@foreach` keep the one that was chosen while the page was loading.
