---
"@fudic/compiler": patch
---

A `signal` or a `computed` can share its line with something else: `const cart = inject(Cart), total = computed(…)`, or the props and a signal in one `const`. The browser got that line without the signal, or with a call to `props` that is not there, and the component stopped with an error.
