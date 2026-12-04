# `@fudic/workbench`

The acceptance criteria of a component, a page or a flow between pages, run in a real browser:
green or red on every save, in the editor, and from the command line.

```
app-tabs.fud
app-tabs.fudspec          the criteria
app-tabs.fixture.ts       the props each criterion mounts with (`props <name>`)
fudic/terms/{given,when,then}/<term>.js   your own terms, when the stock ones are not enough
fudic/bench.js            your own extension of the workbench, optional

routes/usuarios.fudspec   page /usuarios: the route with its layout, by its URL
routes/usuarios.fixture.ts  what the page's criteria put in place of load, its calls, paths, services
src/flows/alta.fudspec    flow alta: the real server, across pages
src/flows/alta.fixture.ts the services each criterion of the flow gets
```

## Setup

1. Add it to the app, next to the app's `package.json` (in a monorepo, the app's, not the
   repository's):

   ```sh
   pnpm add -D @fudic/workbench @fudic/terms
   ```

   `@fudic/terms` is what the terms run on, and the stock vocabulary (`click`, `press`,
   `visible`, `text`, `slotted`…): without it, no term has a `ctx`.

2. Have a browser. It runs the criteria in the system Chrome, or else the system Edge (every
   Windows 10/11 has it), or else the Chromium Playwright downloads:

   ```sh
   npx playwright-core install chromium
   ```

3. For the editor, install the Fudic extension for VS Code. Working on fudic itself, build it from
   the repository and install it in one step, then reload the window
   (`Developer: Reload Window`):

   ```sh
   pnpm --filter fudic-vscode install:vsix
   ```

## In VS Code

1. Open the app's folder, or a folder above it (File → Open Folder). The extension looks for
   `node_modules/@fudic/workbench` from the open file up to the workspace folder.
2. Open a component's `.fud` or its `.fudspec`.
3. Press **Ctrl+K V** (`Cmd+K V` on a Mac), or click the preview icon in the editor's title bar,
   or run **Fudic: Open Workbench** from the command palette.

The workbench opens in a tab beside the editor and runs every criterion. Each criterion is a card
with its steps, its verdict and what the measuring browser saw: a shot at the end (and one before
the first `when`), with a box on every element a step located. The ones that fail come first,
with what was expected against what it got. **Live** opens the criterion's page, alive, to touch
it.

Saving the `.fud`, a component it links, the `.fudspec`, the fixture or a term runs it again.

| | |
|---|---|
| `r` · Run all | every criterion |
| `f` · Run failing | the ones that did not pass |
| `p` · Pause | saving does not run; resuming runs once if something was saved |
| `Esc` · Cancel | stops the running criteria |
| Pin | saving runs only the pinned criterion |
| `j` `k` `Enter` `l` | move between cards, fold, open Live |

The `.fudspec` shows a mark in the margin of each criterion, the failing ones in Problems, and a
«▶ Run» above each. The status bar says `app-tabs 2/3`. The tab's «Open in browser» shows the same
page in your browser.

One process serves every component of a project: opening the second one starts nothing. Closing
the last tab stops it, and the browser with it.

Settings: `fudic.workbench.browser` (`auto`), `fudic.workbench.workers` (`4`),
`fudic.workbench.node` (the Node that runs it).

When it does not open:

| The editor says | Do |
|---|---|
| `@fudic/workbench` is not installed in this workspace | step 1 of Setup, in the app the file belongs to |
| could not run Node | set `fudic.workbench.node` to your Node executable |
| FUD0975, could not launch a browser | step 2 of Setup, or choose one in `fudic.workbench.browser` |
| FUD0970 | the file is not a component with a tag, nor a `.fudspec`: a layout does not open, nor a route without its `.fudspec` |

## From the command line

`fudic new` writes this script in the app's `package.json`; add it to an app that lacks it:

```json
"scripts": { "spec": "fudic-workbench run --pass-with-no-specs" }
```

And run it from the app's folder:

```sh
pnpm spec                                        # every .fudspec of the app (or `fudic spec`)
pnpm exec fudic-workbench run src/components     # the ones under a folder
pnpm exec fudic-workbench run src/components/app-card.fudspec
pnpm exec fudic-workbench run --browser msedge   # in another browser
pnpm exec fudic-workbench run --json             # one JSON message per line
```

```sh
fudic-workbench run [<path>…] [--browser <b>] [--workers <n>] [--json] [--pass-with-no-specs] [--failing]
```

Without paths it runs every `.fudspec` under the current folder (`node_modules`, `dist` and hidden
folders aside); a path can be a `.fudspec`, a `.fud` or a folder. It exits with `0` only when
every criterion passed, so it is a CI step as it is:

```
app-card
  ✓ altura-minima                  252 ms
  ✗ titulo-largo-visible           268 ms
      then app-card says "A tilte long enough"
        expected  A tilte long enough
        actual    A title long enough that it has to wrap onto a second line inside the card
3 criteria · 2 pass · 1 fail · 0 error · 2.4 s · chrome
```

`--json` prints one JSON message per line instead, and a last `summary` line. Nothing to run is
an error, so a CI that lost its specs does not pass — unless `--pass-with-no-specs`, which is what
the `spec` script of a project `fudic` creates uses until it has its first `.fudspec`.

`<b>` is `auto`, `chrome`, `msedge`, `chromium`, `firefox` or `webkit`. Firefox and WebKit are
Playwright's builds: `npx playwright-core install firefox`.

`--failing` runs only the criteria that did not pass last time; with no last run, all of them.

## The report of a criterion

Every run answers one report per criterion, made to be read by a tool (or a model) without
matching messages by hand. With `--json`, each `result` line is followed by a `report` line; from
code, `runSpecs` returns them in `reports`, in the order of the criteria in each `.fudspec`:

```json
{ "v": 2, "type": "report", "tag": "acme-button",
  "spec": "src/components/acme-button/acme-button.fudspec", "id": "disabled-no-press",
  "at": { "file": "src/components/acme-button/acme-button.fudspec", "line": 12, "column": 1 },
  "verdict": "fail", "ms": 184,
  "failed": { "step": "then  emitted press 0", "at": { "file": "…", "line": 16, "column": 5 },
              "expected": "0 times", "actual": "1" },
  "source": { "at": { "file": "src/components/acme-button/acme-button.fud", "line": 22, "column": 3 },
              "quote": "<button disabled=@disabled>" },
  "shots": { "after": ".fudic/runs/acme-button/disabled-no-press.after.png" },
  "pageErrors": [] }
```

- `failed` is the first `then` that said no, with what it expected and what it found, as text.
- `broken` replaces it when the criterion could not reach a verdict: the step that threw, and
  every reason as a diagnostic with its code — a term that does not exist (`FUD1201`), a step that
  ran out of time (`FUD1202`), a reference that matches several elements (`FUD1203`), a term that
  threw (`FUD1204`), a page that did not load (`FUD1200`), an error in the page (`FUD1205`),
  `fudic/bench.js` (`FUD1206`), anything else (`FUD1207`).
- `source` is the element the step located, back in the `.fud` that wrote it, and that line. The
  workbench compiles every page with `sourceLocations` on, so each element carries
  `data-fud-src="<file>:<line>:<column>"`; a text inside an element no `.fud` wrote lands on the
  nearest one that did.
- `shots` are on disk, under `.fudic/runs/<tag>/`, only for criteria that did not pass. They are
  removed once the criterion passes.

A component that does not compile publishes a `problem` with every one of its diagnostics, each
with its file, line and column in the `.fud`. The project's last report is kept in
`.fudic/runs/last-spec.json`; that is what `--failing` reads.

`outlineOf(page, selector)` gives a piece's accessibility tree, as Playwright's ARIA snapshot
writes it: the reference that `outline` of `@fudic/testing` answers the same as.

## The workbench process

```
fudic-workbench <file> [--port <n>] [--keep] [--browser <b>] [--workers <n>]
```

Its first line on stdout is `{"url","tag","component","criteria","browser"}`, or `{"error":…}`
and exit 1. After it, every message its shells receive, one JSON line each. On stdin it takes one
JSON command per line:

```json
{"v":2,"type":"open","file":"/…/app-card.fud"}
{"v":2,"type":"close","tag":"app-card"}
{"v":2,"type":"run","tag":"app-card","ids":["altura-minima"]}
{"v":2,"type":"run","tag":"app-card","failing":true}
{"v":2,"type":"pin","tag":"app-card","id":"altura-minima"}
{"v":2,"type":"pause","tag":"app-card","paused":true}
{"v":2,"type":"cancel","tag":"app-card"}
```

It stays up until stdin closes or `SIGINT`, and then closes the browser and Vite and deletes its
pages (`node_modules/.fudic-bench/<pid>/`; `--keep` leaves them). A folder left by a process that
died is swept by the next one.

From code: `openWorkbench(file, options)` and `runSpecs(paths, options)`.

## How it runs

One server on `127.0.0.1`: each component's shell at `/__bench/<tag>/`, its WebSocket, and the
project's Vite with the fudic plugin behind them. The project's `vite.config` is not loaded; its
`fudic.json` is. Type errors are the editor's and the build's: the workbench does not check types.

Each criterion gets a generated page that mounts the component alone, with nothing of the
workbench in it. A `Signal` prop in the fixture is owned by a small host component the workbench
writes, seeded with the fixture's initial value (it must be a JSON value). The component is
mounted without the app's layout, so a sheet the layout links does not reach it.

Criteria run in parallel, each in its own page; a page has 30 s to load.

## Pages and flows

A `page` or a `flow` runs on a second Vite, the app's: the user's own `vite.config`, its real
`routesDir`, and the Service Worker installed (in preview mode, whatever `sw.json` says for dev).
Each criterion gets a browser context of its own and a cookie, `fudic-bench=<run>-<n>.<slug>`,
that every request of it carries — navigation, functions, the data endpoint, remote rules, the
Service Worker's. The server reads the criterion off it through the bench's hooks
(`installBench`, `createBench` of `@fudic/vite`): the fixture's `data` in place of `load`, the
answers of `answers` in place of a function or a remote rule, the `services` of the criterion in
its root container, and its clock. What the fixture does not name runs for real, and every call
goes to the criterion's log, which `called` and `sent` read and the report shows.

- A flow's `services` are created once per criterion: what one creates, no other sees.
- `as <who>` opens another context, with the same criterion cookie and none of the others.
- Before every `then` the page is quiet: no request of its documents or its Service Worker on its
  way, no `setTimeout` due within a second, no animation frame. A page that does not settle in 5 s
  is `FUD1508`, with what was still pending; a `setInterval` does not count.
- `clock` installs Playwright's clock and stops it at that instant, with the criterion's server
  standing at the same time; only `wait` moves them.
- A criterion with `offline` runs against the app built (`node_modules/.fudic-bench/<pid>/app/dist`,
  rebuilt when a file of the app changes) and served with `vite preview`: in dev the Service
  Worker paints no route.
- A backend that is not fudic's server reads the same cookie and asks either Vite
  `GET /__bench/criterion/<id>` for `{ services, answers, clock }` by name.

## Recording

```sh
pnpm exec fudic-workbench record [<path>…] [--criterion <id>]… [--browser <b>] [--json]
```

Runs the criteria of pages and flows against the real server, without `data` and `answers`, and
writes what it answered into their fixtures under the criterion's name: each `data` the route
asked for (`<criterion>`, `<criterion>-2`…), each function's last answer in `calls['<criterion>']`,
a received file as `file('./fixtures/<criterion>/<name>')` with its bytes beside it. The
`.fudspec` lines are renamed to them, so the criterion runs afterwards with the server stopped.
Only a criterion that passes is recorded; a value that cannot be written as a literal is
`FUD1515` and left out. A component's spec is not recorded. `runSpecs(paths, { record: true })`
does the same and answers `recording`.

## The terms' `ctx`

A term module is `run(ctx, args)` → `{ pass, evidence }`, with `args` by the names in
`meta.params` (a `number` parameter arrives as a number). An evidence `{ expected, actual }` is
shown one against the other; any other evidence of a `then` is reported with the term's
`describe` as what was expected.

The workbench does not build `ctx`: its extensions do, in order — the stock one of
`@fudic/terms`, then the project's `fudic/bench.js` — and each can also prepare the page before
the component is mounted. `ctx` is the real Playwright page, `locate`, `act` and `text`; see
`@fudic/terms`. An extension that throws leaves the criterion in error, naming its file. The
component is mounted alone on its own page: nothing navigates.

## The first click

A component that is not hydrated yet receives its first gesture through the hydration capturer,
which holds it, loads the component and replays it a few milliseconds later. So a gesture made
through `ctx.act` returns only once the page has served it: when the nearest hydratable host was
not defined before acting, it waits for its `fud:hydrated`, and then one animation frame. A
`then` after a `when` reads the state the gesture produced.

## Verdicts

- **error** — a step threw (a missing term, an ambiguous reference, a timeout), the page did not
  load, or the page logged an uncaught error. The first error stops the criterion.
- **fail** — a `then` answered `pass: false`. A red `then` does not stop the others.
- **pass** — otherwise.

A `.fudspec` with errors runs nothing: the shell shows its diagnostics instead.
