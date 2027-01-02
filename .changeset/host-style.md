---
"@fudic/diagnostics": patch
"@fudic/compiler": patch
"@fudic/mcp": patch
---

A `style:` on a component's own tag is an error (`FUD0720`), as a `class:` already was. It was dropped with no word. Give the host an attribute instead, and style it with `:host([…])`.
