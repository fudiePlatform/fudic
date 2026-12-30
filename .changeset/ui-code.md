---
"@fudic/ui": patch
---

`fud-code`, the code that comes in a message, with a box for each character and one value: `<fud-code .label="Code" @complete=@check($value)>`. Pasting writes the whole code, copying takes it, and a phone fills it in.
