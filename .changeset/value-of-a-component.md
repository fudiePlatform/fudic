---
"@fudic/compiler": patch
"@fudic/forms": patch
"@fudic/typecheck": patch
"@fudic/language-core": patch
"@fudic/language-server": patch
"@fudic/diagnostics": patch
"@fudic/vite": patch
"@fudic/cli": patch
"fudic-vscode": patch
---

`$value` works on the tag of a component that is a control: `<fud-switch @change=@save($value)>` is given a `boolean`. It is the value of the field the component names in `shadowrootreferencetarget`, with its type, in the build and in the editor, alone and in a list with `delegate:`.
