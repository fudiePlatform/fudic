# Contributing to Fudic

Bugs and ideas go to the [issues](https://github.com/fudiePlatform/fudic/issues). Before a large change,
open one: the framework is written from specs, and yours may already be in
[`docs/sdd/`](./docs/sdd/INDEX.md) (in Spanish).

Good places to start:

- **A deploy connector for your platform.** [`@fudic/deploy`](./packages/deploy) is what one is written
  with, [`@fudic/cloudflare`](./packages/cloudflare) is a real one, and
  [`examples/connector-folder`](./examples/connector-folder) the smallest.
- **The C# backend interface**, so a `.fudapi` is implemented outside TypeScript.
- **A piece of the style guide**, in [`@fudic/guide`](./packages/guide).

## Set up

- Node.js `>=22.12.0` (see [`.nvmrc`](./.nvmrc))
- [pnpm](https://pnpm.io) `11.x`, managed by Corepack

```sh
pnpm install      # install all workspace dependencies
pnpm build        # build every package, then the examples
pnpm typecheck    # strict type-check across packages
pnpm --filter @fudic/compiler test    # the tests of one package
```

The whole suite takes long on one machine. GitHub runs it for you, split, on every push to a pull request.

The extension has its own guide: [EXTENSION-DEV.md](./EXTENSION-DEV.md).

## A pull request

- It goes to `main`, and the `close` check has to be green.
- If somebody who uses fudic will notice the change, it brings a note for the changelog: run
  `pnpm changeset`. See [`.changeset/`](./.changeset/README.md).
- New code comes with its tests. A new package keeps 100 % coverage.
- Code, comments and commit messages are in English.

## Try your changes in a real project

`pnpm registry` builds the packages and serves them from a registry on your machine, at
`localhost:4873`. Leave it running in its own terminal: it starts from scratch each time.

```sh
pnpm registry               # build, publish there and stay up until Ctrl-C
pnpm registry --no-build    # the same, with the dist folders as they are
```

In another terminal, use it for one command, so nothing is left configured:

```sh
npm install -g @fudic/cli --registry http://localhost:4873/
pnpm_config_registry=http://localhost:4873 fudic new demo
```

To go back to the published version, `npm install -g @fudic/cli`.
