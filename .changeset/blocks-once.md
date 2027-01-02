---
"@fudic/compiler": patch
"@fudic/dom": patch
---

A component's JavaScript is smaller, up to a fifth less with an `@if` or a `@foreach`. Creating a block and hydrating it are written once, and what every block needs to place, move and remove its nodes is no longer copied into each one.
