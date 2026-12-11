# @fudic/deploy

What every fudic deploy adapter shares. It knows no platform.

- `BuiltApp`: what `vite build` writes in `.fudic/edge/deploy.json` — the pages, whether each goes
  as a file, their `Link`, the headers every page and file carries, the uploads.
- `deployUnits(apps)`: the apps with `deploy` in `fudic.json`, joined by `group`.
- `assetLayout(unit)`: every file of a group, where it is served and what it is (`FileKind`).
- `headerPlan(unit)`: the headers of each file, most specific rule first, in no host's format.
- `Adapter`: what `@fudic/<target>` exports as `adapter` — `prepare`, `preview`, `deploy`,
  `scaffold`, and the modules its platform gives the server code.
- `adapterFor(target, root)`: the adapter installed in the project.

`fudic build`, `fudic preview` and `fudic deploy` use it; an app does not import it.
