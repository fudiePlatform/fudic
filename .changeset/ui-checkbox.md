---
"@fudic/ui": patch
"@fudic/forms": patch
"@fudic/core": patch
---

`fud-checkbox`, something to accept or one of several things to choose. It has its three states: `.indeterminate=@(true)` says it is neither on nor off, which is what «all of them» shows when only some are. For a text with a link, write it inside the tag: `<fud-checkbox .required=@(true)>I accept the <a href="/terms">terms</a></fud-checkbox>`.

A component of yours with a checkbox in it can do the same: mark the `<input>` with `data-indeterminate`. The server paints it, and only a checkbox in that state comes up when the page loads, so a screen reader hears it.
