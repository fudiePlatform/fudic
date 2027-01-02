---
"@fudic/compiler": minor
---

A component bound with `control=@claim.photos` is given the limits its field has in the `.fudapi`, so a page does not repeat them: `required`, `min` and `max` of a number, `max` of how many fit in a list, and `accept` and `maxSize` of a file. Each one goes in the prop of that name, if the component declares it. What you write on the tag still wins. If a component of yours has one of those props with another meaning, write it on the tag or give it another name.
