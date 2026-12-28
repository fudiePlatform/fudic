# Changelog

What changes for you in each version of fudic. Every `@fudic/*` package and the VS Code extension share
the same version number.

Before 1.0, a patch (`0.1.x`) breaks nothing. A minor (`0.x.0`) can, and says here how to update.

## 0.1.1

### Patch changes

- The MCP guide, the packages and the extension introduce Fudic as what it is: a Backend for Frontend (BFF) built on Web Components. The extension's page says how to start, which platforms it runs on, and what it runs and sends.
- Every package says the Node version it needs, so npm and pnpm warn you when yours is older than 22.12.
- The extension is on [Open VSX](https://open-vsx.org/extension/fudic/fudic-vscode) too, for Cursor, Windsurf, Antigravity and VSCodium.

## 0.1.0

First public release.

- Components in one file, `.fud`: HTML, scoped CSS and Razor-style `@` syntax, rendered with
  Declarative Shadow DOM.
- `@fudic/cli`, the `fudic` command: it creates apps and workspaces, generates their pieces, and runs,
  builds and tests them.
- A VS Code extension for Windows, Linux, Alpine Linux and macOS, on x64 and ARM.
- Documentation and tutorials at [fudic.dev](https://fudic.dev).
