---
"@fudic/formatter": patch
"@fudic/cli": patch
"fudic-vscode": patch
---

A comment of several lines in a `<style>` stays where it is. Each time the file was formatted, its second line and the ones after went four spaces further to the right, and `fudic fmt --check` never passed.
