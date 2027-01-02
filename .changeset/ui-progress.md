---
"@fudic/ui": patch
---

`fud-progress`, how much of something is done: `<fud-progress .label="Uploading" .value=@p.loaded .max=@p.total>`. It takes what `$progress()` of a form says. While the total is not known the bar moves and says no number, and it says 100 % only when it is over.
