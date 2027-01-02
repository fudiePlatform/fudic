---
"@fudic/workbench": patch
"fudic-vscode": patch
---

The workbench runs two criteria at once instead of four. Each one takes about half as long and the whole run ends about when it did: the four spent the time waiting for each other. `--workers` and `fudic.workbench.workers` still choose another number. And a tab opened when the run is already over says how long it took, not `0.0 s`.
