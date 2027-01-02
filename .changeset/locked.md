---
"@fudic/history": patch
"@fudic/mcp": patch
"@fudic/cli": patch
"@fudic/diagnostics": patch
---

A piece can be locked: `fudic_record { event: "locked" }`, only when you say so. Its files are not written through the MCP and its history takes no other line until you ask to reopen it (`FUD1414`). `fudic history` says whether it is locked, and whether somebody changed it all the same.
