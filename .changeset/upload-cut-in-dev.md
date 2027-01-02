---
"@fudic/http": patch
---

An upload that is cancelled, or cut by leaving the page, is no longer reported as an error of the app: `fudic dev` covered the page with "aborted", and a deployed server wrote it in its log.
