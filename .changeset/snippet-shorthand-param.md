---
"@fudic/compiler": patch
---

A parameter of a `@snippet` can be written as a shorthand property, `t("Take out {name}", { name })`. Before, it left code that is not valid, and a page that used the component lost its props.
