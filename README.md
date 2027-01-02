# Fudic

**A Backend for Frontend (BFF) built on Web Components.**
**A framework designed to disappear.**

### [fudic.dev](https://fudic.dev)

[Documentation](https://fudic.dev/docs/getting-started) ·
[Tutorials](https://fudic.dev/tutorials/) ·
[Components](https://fudic.dev/components/) ·
[MCP for your agent](https://fudic.dev/mcp/)

[![fudic.dev](https://img.shields.io/badge/web-fudic.dev-a9472a)](https://fudic.dev)
[![npm](https://img.shields.io/npm/v/%40fudic%2Fcli?label=%40fudic%2Fcli)](https://www.npmjs.com/package/@fudic/cli)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)
[![VS Code extension](https://img.shields.io/badge/VS%20Code-extension-007acc)](https://marketplace.visualstudio.com/items?itemName=fudic.fudic-vscode)
[![Coverage: 27 of 31 packages at 100 %](https://img.shields.io/badge/coverage-100%25%20in%2027%20of%2031%20packages-brightgreen)](https://github.com/fudiePlatform/fudic/actions/workflows/close.yml)

What you learn is the web, not Fudic: you write HTML, CSS and TypeScript, the server renders it, and
JavaScript arrives only where a component needs it. Every piece the platform standardizes is a piece
Fudic stops sending.

- **100 · 100 · 100 · 100** in Lighthouse, on mobile and desktop
  ([how it is measured](https://fudic.dev/docs/performance/lighthouse))
- **2.44 KiB** of JavaScript on the critical path ([what they are](https://fudic.dev/#standard))
- **0 JS** on a page with no state ([why](https://fudic.dev/#standard))
- **155/100 · A+** in Mozilla Observatory, 12 of 12 mandatory tests
  ([how to get it](https://fudic.dev/tutorials/observatory))
- **100 % test coverage** in 27 of the 31 packages, in lines, branches, functions and statements. The
  other four (`cli`, `compiler`, `transport` and `vite`) are above 96 % in all of them
  ([measured by GitHub](https://github.com/fudiePlatform/fudic/actions/workflows/close.yml))

## Try it

You need Node.js 22.12 or later and [pnpm](https://pnpm.io/installation).

```sh
npm install -g @fudic/cli
fudic new my-app
cd my-app
fudic dev
```

Open <http://localhost:5173/>. To use npm instead of pnpm, `fudic new my-app --pm npm`, with npm 11: the
npm 10 that comes with Node 22 cannot install Vitest 4.

Then install the [VS Code extension](https://marketplace.visualstudio.com/items?itemName=fudic.fudic-vscode):
IntelliSense in every Fudic file, and a workbench that runs your acceptance criteria in a real browser
each time you save.

## What you write

A component is one `.fud` file: HTML, scoped CSS and a Razor-style `@` syntax.

```html
@code {
  import { signal } from "@fudic/core";

  const n = signal(0);
  function inc() { n.set(n() + 1); }
}

<myapp-counter>
  <template shadowrootmode="open">
    <button @click=@inc>+1</button>
    <output>@n()</output>
  </template>
</myapp-counter>
```

What reaches the browser is HTML, with the shadow root already written (simplified):

```html
<myapp-counter>
  <template shadowrootmode="open">
    <button>+1</button>
    <output>0</output>
  </template>
</myapp-counter>
```

It paints with no JavaScript. The counter wakes up on the first interaction, and the click is not lost
while its code arrives.

## The three pieces

- **`.fudapi`: the contract with the server.** What a route or a component asks for is declared once
  (its data, its functions, its forms and their validation) and typed on both sides.
- **`.fudspec` and the MCP server: criteria an agent cannot move.** Acceptance criteria run in a real
  browser. An LLM can write them with you, but you approve them, and each approval is recorded with the
  hash of what you approved.
- **Security from the first page.** `fudic new` sets a CSP with nonces and hashes, Trusted Types and the
  rest of the headers, in files you can read and change.

## Status

Fudic is at **0.1.0**. It is what [fudic.dev](https://fudic.dev) is built with, and its API can still
change before 1.0: the [changelog](./CHANGELOG.md) says what changes and how to update.

It has one maintainer and is looking for a community. Three good places to start: a deploy connector for
your platform, the C# backend interface, or a piece of the style guide. See
[CONTRIBUTING](./CONTRIBUTING.md).

## Repository

A **pnpm monorepo**. Everything a project installs is under [`packages/`](./packages):

| Area | Packages |
|---|---|
| Language | [`compiler`](./packages/compiler) (`.fud`), [`api`](./packages/api) (`.fudapi`), [`spec`](./packages/spec) (`.fudspec`), [`diagnostics`](./packages/diagnostics) (every `FUDnnnn` code) |
| Runtime | [`core`](./packages/core) (signals, tasks, pipes), [`dom`](./packages/dom) (DOM contract and hydration), [`ssr`](./packages/ssr) (streaming serializer), [`transport`](./packages/transport) (the Service Worker that renders routes) |
| Server | [`server`](./packages/server) (pages, data and functions from a `Request` to a `Response`), [`http`](./packages/http) (server functions and middlewares), [`di`](./packages/di), [`forms`](./packages/forms), [`i18n`](./packages/i18n) |
| Build and tooling | [`vite`](./packages/vite) (the Vite plugin), [`cli`](./packages/cli) (`fudic new`, `fudic dev`, `fudic g`…), [`config`](./packages/config), [`conventions`](./packages/conventions), [`resolve`](./packages/resolve), [`baseline`](./packages/baseline), [`formatter`](./packages/formatter), [`guide`](./packages/guide) (the style guide) |
| Components | [`ui`](./packages/ui) (accessible components drawn with your style guide: [see them](https://fudic.dev/components/)) |
| Deploy | [`deploy`](./packages/deploy) (what a connector is written with), [`cloudflare`](./packages/cloudflare) |
| Tests | [`testing`](./packages/testing) (unit tests in vitest), [`terms`](./packages/terms) (the words `.fudspec` criteria are written with), [`workbench`](./packages/workbench), [`history`](./packages/history) (`.fudlog`) |
| Editor and agents | [`language-core`](./packages/language-core), [`typecheck`](./packages/typecheck), [`language-server`](./packages/language-server), [`vscode`](./packages/vscode) (the VS Code extension), [`mcp`](./packages/mcp) (the MCP server) |

They are on npm as `@fudic/<name>`, except `vscode`, which is in the Marketplace, and
[`tsconfig`](./packages/tsconfig), which only this repo uses.

| Folder | What it is |
|---|---|
| [`examples/`](./examples) | Apps that exercise the framework end to end; `pnpm build` builds them after the packages, so a broken example breaks the build. |
| [`tutorials/`](./tutorials) | The finished project of every tutorial on [fudic.dev/tutorials](https://fudic.dev/tutorials/). |
| [`web/`](./web) | fudic.dev itself: a fudic workspace with the documentation, the tutorials, the [components](https://fudic.dev/components/) and the MCP guide. |
| [`docs/sdd/`](./docs/sdd/INDEX.md) | The specs that guide the implementation (in Spanish) and the progress log. |

To build it and run its tests, see [CONTRIBUTING](./CONTRIBUTING.md).

## License

[MIT](./LICENSE)
