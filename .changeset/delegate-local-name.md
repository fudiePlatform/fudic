---
"@fudic/compiler": patch
---

A variable inside a function of `@code` with the name of the loop, as in `const row = …`, no longer breaks `@click=@remove(row)` with `delegate:row`: the press failed with "row is not defined".
