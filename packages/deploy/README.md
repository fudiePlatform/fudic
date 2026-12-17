# @fudic/deploy

What a fudic deploy connector is written with. It knows no platform.

- `Connector`: what a connector's package exports as `connector` — `prepare`, `preview`, `deploy`,
  `scaffold`, the modules its platform gives the server code, and `contract`.
- `CONTRACT`: the contract version this copy speaks; a connector sets its `contract` to it.
- `BuiltApp` and `DeployUnit`: what `vite build` writes in `.fudic/edge/deploy.json`, and the apps
  that go out together.
- `assetLayout(unit)`: every file of a group, where it is served and what it is (`FileKind`).
- `headerPlan(unit)` and `headersAt(plan, path)`: the headers of each file, in no host's format.

`@fudic/deploy/host` is what fudic itself uses to load connectors; a connector does not import it.
