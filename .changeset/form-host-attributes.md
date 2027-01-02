---
"@fudic/compiler": patch
"@fudic/language-core": patch
---

The tag of a component marked `formassociated` takes `name`, `form`, `disabled` and `readonly`, as HTML gives them to any element of a form. The editor and the build said they did not exist.

An `<input type=@type>` whose `type` is a prop declared with a list of words, such as `"text" | "email"`, downloads the code of that field alone.
