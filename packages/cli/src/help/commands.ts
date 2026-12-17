/**
 * The help of each command (BUG-50 §4.1, §6.6): what it does in a sentence, its arguments, its
 * options said as what they do for the user, and two examples. One record per command, rendered
 * by one function, so every help has the same shape.
 */

/** A command that has a help of its own: `fudic <topic> --help`. */
export type Topic =
  | 'new'
  | 'generate'
  | 'generate component'
  | 'generate page'
  | 'generate layout'
  | 'generate app'
  | 'generate lib'
  | 'generate guide'
  | 'generate service'
  | 'generate form'
  | 'generate pipe'
  | 'generate middleware'
  | 'generate rule'
  | 'generate style'
  | 'generate spec'
  | 'generate flow'
  | 'generate term'
  | 'generate snippet'
  | 'generate api'
  | 'generate showcase'
  | 'generate error-page'
  | 'generate sw'
  | 'add'
  | 'dev'
  | 'preview'
  | 'build'
  | 'deploy'
  | 'test'
  | 'spec'
  | 'fmt'
  | 'translate'
  | 'approve'
  | 'accept'
  | 'history'
  | 'guide'
  | 'cert';

interface CommandHelp {
  readonly usage: string;
  readonly alias?: string;
  /** Already wrapped. */
  readonly about: string;
  /** `[argument, what it is]`; a `\n` in the text continues under it. */
  readonly args: readonly (readonly [string, string])[];
  readonly options: readonly (readonly [string, string])[];
  readonly examples: readonly string[];
}

const DRY_RUN = ['--dry-run', 'show what it would create; writes nothing'] as const;
const FORCE = ['--force', 'overwrite files that already exist'] as const;
const PURPOSE = ['--purpose <text>', 'what it is for, in one sentence: the first line of its .fudlog'] as const;
const IN_APP = ['--project <name>', 'the app to add it to   (default: the one you are in)'] as const;
const IN_PROJECT = ['--project <name>', 'the app or library to add it to   (default: the one you are in)'] as const;

const HELP: Readonly<Record<Topic, CommandHelp>> = {
  new: {
    usage: 'fudic new <name>',
    about: `Creates an app in a new folder <name>, styled with @fudic/guide (the style guide
fudic.dev uses), installs its dependencies and makes the first commit. With
--workspace it creates a workspace instead: one repo with apps/ and libs/, and
the app and the libraries you name, each depending on @fudic/guide.`,
    args: [['<name>', 'the folder, and the name of the app or the workspace']],
    options: [
      ['--workspace', 'a workspace: apps/ and libs/'],
      ['--app <name>', 'with --workspace: its first app, served at /'],
      ['--lib <name>', 'with --workspace: a library in libs/; repeatable'],
      ['--uses <lib>', 'with --app: also create that library, used by the app; repeatable'],
      ['--id <id>', 'the identity of the app for its caches; never change it   (default: its name)'],
      ['--prefix <p>', 'what turns "button" into <p-button>   (default: the app\'s name)'],
      ['--layout <name|href>', "a name: the app's own layout   (default: _layout). An href: a library's, e.g. @shop/ui/layouts/main.fud"],
      ['--locale <tag>', "the app's language, a BCP 47 tag   (default: en)"],
      ['--target <name>', 'where you deploy it: static or cloudflare, as fudic add <target>   (default: static)'],
      ['--pm <pnpm|npm|yarn>', 'the package manager   (default: pnpm)'],
      ['--no-install', 'do not install the dependencies'],
      ['--no-git', 'no git repository and no first commit'],
      ['--sw', 'with a Service Worker: sw.json and sw.headers   (later: fudic g sw)'],
      ['--bare', 'a home page with only its title, not the welcome page and its counter'],
      DRY_RUN,
    ],
    examples: ['fudic new shop --locale es', 'fudic new shop --workspace --lib ui'],
  },
  generate: {
    usage: 'fudic generate <type> <name>',
    alias: 'fudic g',
    about: `Adds a piece to a project: the app or library you are in, or the one
--project names.`,
    args: [
      ['component', 'a component in its own folder, with its unit test, spec and fixture   (c)'],
      ['page', 'a page and its unit test   (p)'],
      ['layout', 'a layout and its unit test   (l)'],
      ['app', 'another app in the workspace   (a)'],
      ['lib', 'a component library in the workspace'],
      ['guide', 'a copy of @fudic/guide, the style guide, to make your own'],
      ['service', 'a service you can inject'],
      ['form', 'a form and its unit test'],
      ['pipe', 'a pipe: its contract, its implementation and its unit test'],
      ['middleware', 'a middleware: its .fudapi and the halves it declares'],
      ['rule', 'a validation rule: its .fudapi and its check'],
      ['style', 'a global stylesheet of the project'],
      ['snippet', 'a snippet in a file of snippets, and its unit test'],
      ['spec', 'the .fudspec criteria of a component or a page   (s)'],
      ['flow', 'the .fudspec criteria of a flow between pages'],
      ['term', 'a step you can use in .fudspec criteria   (t)'],
      ['api', 'the server of a route or a component: its .fudapi, its handler and its link'],
      ['showcase', 'a page per component that shows each case of its fixture'],
      ['error-page', "the error page: an app's own, or the one a library offers its apps"],
      ['sw', 'the Service Worker of an app: its sw.json and sw.headers'],
    ],
    options: [],
    examples: ['fudic g component button --project ui', 'fudic g page about'],
  },
  'generate component': {
    usage: 'fudic generate component <name>',
    alias: 'fudic g c',
    about: `Creates a folder under src/components with the component, its unit test, its
.fudspec criteria and their fixture.`,
    args: [
      [
        '<name>',
        `"button" becomes <ui-button> with the project's prefix (ui-).
A name with a hyphen, like "shop-button", is used as it is.`,
      ],
    ],
    options: [
      IN_PROJECT,
      ['--dir <path>', 'another folder of the project, e.g. src/routes/blog/components'],
      ['--skip-test', 'no unit test'],
      ['--skip-spec', 'no .fudspec and no fixture'],
      ['--slot', 'put a <slot> in the markup'],
      ['--no-style', 'no <style>'],
      ['--in <file>', 'also link it from that page or layout; repeatable'],
      PURPOSE,
      DRY_RUN,
      FORCE,
    ],
    examples: ['fudic g component button --project ui', 'fudic g c card --in src/routes/index.fud'],
  },
  'generate page': {
    usage: 'fudic generate page <route>',
    alias: 'fudic g p',
    about: `Creates the page that answers <route> under src/routes, linking the nearest
layout, and its unit test. Every page links a layout: with none to link, it writes
nothing and says how to create one (fudic g layout _layout) or pick one (--layout).`,
    args: [
      [
        '<route>',
        `"about" is /about, "blog/:slug" is /blog/anything and "/" is the home page.
The file is src/routes/about.fud, src/routes/blog/[slug].fud, src/routes/index.fud.`,
      ],
    ],
    options: [
      IN_APP,
      ['--dir <path>', 'another folder for the routes   (default: src/routes)'],
      ['--layout <path|href>', "this layout instead of the nearest one: a path from where you run the command, or a library's href, e.g. @shop/ui/layouts/main.fud"],
      ['--server', 'with a load declared in its .fudapi and implemented in src/server'],
      ['--sections <a,b>', 'fill only these sections of the layout   (default: all)'],
      ['--skip-test', 'no unit test'],
      PURPOSE,
      DRY_RUN,
      FORCE,
    ],
    examples: ['fudic g page about', 'fudic g p blog/:slug --server'],
  },
  'generate layout': {
    usage: 'fudic generate layout <name>',
    alias: 'fudic g l',
    about: `Creates a layout under src/layouts, the frame the pages under it are written
into, its stylesheet in src/styles, which it links, and its unit test. In a library,
the apps that use it link it by the package name:
<link rel="layout" href="@shop/ui/layouts/main.fud">.`,
    args: [['<name>', '"docs" becomes src/layouts/docs.fud']],
    options: [
      IN_PROJECT,
      ['--dir <path>', 'another folder for the layouts   (default: src/layouts)'],
      ['--sections <a,b>', 'the named sections its pages can fill'],
      ['--no-head', 'its pages cannot add to the <head>'],
      ['--no-style', 'no stylesheet of its own'],
      ['--skip-test', 'no unit test'],
      DRY_RUN,
      FORCE,
    ],
    examples: ['fudic g layout docs', 'fudic g l docs --sections nav,aside'],
  },
  'generate app': {
    usage: 'fudic generate app <name>',
    alias: 'fudic g a',
    about: `Creates another app in the workspace, under the apps/ nearest to where it runs (the
root's when there is none), served at its own base URL, and installs its dependencies.`,
    args: [['<name>', 'the folder and the name of the app']],
    options: [
      ['--base <path>', 'the URL it is served at   (default: /<name>/)'],
      ['--uses <lib>', 'a library of the workspace it uses; repeatable'],
      ['--prefix <p>', 'what turns "button" into <p-button>   (default: <name>)'],
      ['--layout <name|href>', "a name: its own layout   (default: _layout). An href: a library's, which it then uses"],
      ['--locale <tag>', 'its language, a BCP 47 tag   (default: en)'],
      ['--id <id>', 'the identity of the app for its caches; never change it   (default: <name>)'],
      ['--dir <path>', 'another folder of the workspace   (default: apps)'],
      ['--sw', 'with a Service Worker: sw.json and sw.headers   (later: fudic g sw)'],
      DRY_RUN,
    ],
    examples: ['fudic g app admin --uses ui', 'fudic g app admin --layout @shop/ui/layouts/main.fud'],
  },
  'generate lib': {
    usage: 'fudic generate lib <name>',
    about: `Creates a library in the workspace, under the libs/ nearest to where it runs (the
root's when there is none): components your apps use, with what it needs to test them. It
is not served.`,
    args: [['<name>', 'the folder and the name of the library']],
    options: [
      ['--prefix <p>', 'what turns "button" into <p-button>   (default: <name>)'],
      ['--uses <lib>', 'another library of the workspace it uses; repeatable'],
      ['--dir <path>', 'another folder of the workspace   (default: libs)'],
      DRY_RUN,
    ],
    examples: ['fudic g lib ui', 'fudic g lib forms --uses ui'],
  },
  'generate guide': {
    usage: 'fudic generate guide',
    about: `The same as fudic guide eject --all: every file of @fudic/guide copied into the
project's folder of pieces, to change. The project keeps depending on @fudic/guide:
each copy replaces the file of the same name.`,
    args: [],
    options: [['--project <name>', 'the project to extract into, in a workspace'], DRY_RUN],
    examples: ['fudic g guide', 'fudic g guide --project web'],
  },
  'generate service': {
    usage: 'fudic generate service <name>',
    about: `Creates a service in src/services, a class your components get with inject(), and
its unit test. It adds @fudic/di to the project if it is not there.`,
    args: [['<name>', '"cart" becomes class Cart in src/services/cart.service.ts']],
    options: [
      IN_PROJECT,
      ['--provided', 'not one for the whole app: a component provides it with provide()'],
      ['--skip-test', 'no unit test'],
      DRY_RUN,
      FORCE,
    ],
    examples: ['fudic g service cart --project web', 'fudic g service wizard --provided'],
  },
  'generate form': {
    usage: 'fudic generate form <name>',
    about: `Creates a form in src/forms, with a required name field, and its unit test. It adds
@fudic/forms to the project if it is not there.`,
    args: [['<name>', '"person" becomes personForm in src/forms/person.fudapi']],
    options: [
      IN_PROJECT,
      ['--skip-test', 'no unit test'],
      DRY_RUN,
      FORCE,
    ],
    examples: ['fudic g form person --project web'],
  },
  'generate pipe': {
    usage: 'fudic generate pipe <name>',
    about: `Creates a pipe in src/pipes: its contract in <name>.fudapi, its one implementation
in <name>.ts — the view, the server and the browser import it — and its unit test.
A view uses it as @(value | name).`,
    args: [['<name>', '"truncate" becomes the pipe truncate in src/pipes/truncate.fudapi']],
    options: [
      ['--on <type>', 'what it formats: a type of the .fudapi   (default: str)'],
      IN_PROJECT,
      DRY_RUN,
      FORCE,
    ],
    examples: ['fudic g pipe truncate', 'fudic g pipe initials --on Person --project ui'],
  },
  'generate middleware': {
    usage: 'fudic generate middleware <name> [--client] [--server]',
    about: `Declares a middleware in src/middlewares/<name>.fudapi and writes each half it
declares, letting the call go on: the server half in src/server, around the handler;
the client half in src/browser, around the request. A chain uses it as use <name>.`,
    args: [['<name>', '"auth" becomes src/middlewares/auth.fudapi']],
    options: [
      ['--server', 'a server half   (the default, without --client)'],
      ['--client', 'a client half; with --server, both'],
      IN_PROJECT,
      DRY_RUN,
      FORCE,
    ],
    examples: ['fudic g middleware auth', 'fudic g middleware log --client --server'],
  },
  'generate rule': {
    usage: 'fudic generate rule <name> [--runs both|server|remote]',
    about: `Declares a validation rule in src/rules/<name>.fudapi, on a field of text and
failing with its own name, and writes its check: in src/browser when it runs at both
ends, in src/server when only the server runs it. A field of a form uses it as
<name> "the text of its error".`,
    args: [['<name>', '"alias-taken" becomes src/rules/alias-taken.fudapi']],
    options: [
      ['--runs <where>', 'both: the browser as you type and the server; server: only on submit; remote: on the server, asked as you type   (default: both)'],
      IN_PROJECT,
      DRY_RUN,
      FORCE,
    ],
    examples: ['fudic g rule no-spaces', 'fudic g rule alias-taken --runs remote'],
  },
  'generate style': {
    usage: 'fudic generate style <name> [--chosen]',
    about: `Creates <name>.css in the project and lists it in the globalStyles of fudic.json:
every component of the project adopts it, after the sheets of its libraries. With
--chosen it lists it in styles: only the components that name it in
shadowrootadoptedstylesheets adopt it.`,
    args: [['<name>', 'letters, digits and _, no hyphen: "theme" becomes theme.css']],
    options: [IN_PROJECT, ['--chosen', 'in styles, for the components that name it   (default: globalStyles)'], DRY_RUN, FORCE],
    examples: ['fudic g style ui --project ui', 'fudic g style theme', 'fudic g style panel --chosen'],
  },
  'generate spec': {
    usage: 'fudic generate spec <component | route>',
    alias: 'fudic g s',
    about: `Writes the .fudspec criteria of a component or a page next to it, and its
fixture. A component's holds the props they mount it with, and a component that
does not exist is created too. A page's holds a sample of what its load returns,
its paths if it has them, and no calls yet: what the fixture does not name runs
for real.`,
    args: [
      ['<component>', 'its tag, or its name without the prefix: "button" or "ui-button"'],
      ['<route>', 'a page, as it sits under src/routes: "/usuarios", "/blog/[slug]", "/"'],
    ],
    options: [IN_PROJECT, DRY_RUN, FORCE],
    examples: ['fudic g spec button --project ui', 'fudic g s /usuarios'],
  },
  'generate flow': {
    usage: 'fudic generate flow <name>',
    about: `Writes the .fudspec criteria of a flow between pages in src/flows/<name>.fudspec,
and its fixture with no services yet: every criterion runs against the real server,
and a group of services puts in-memory ones in place of the real ones.`,
    args: [['<name>', 'lowercase words joined by hyphens: "alta-de-usuario"']],
    options: [IN_APP, DRY_RUN, FORCE],
    examples: ['fudic g flow alta-de-usuario', 'fudic g flow checkout --project web'],
  },
  'generate snippet': {
    usage: 'fudic generate snippet <file> <name>',
    about: `Adds a snippet to src/snippets/<file>.fud — creating the file with the first one —
and its unit test to <file>.test.ts. In a library, apps link the file by the package
name: <link rel="snippet" href="@shop/ui/snippets/ui.fud">.`,
    args: [
      ['<file>', 'the file of snippets, in kebab-case: "ui" is src/snippets/ui.fud'],
      ['<name>', 'what @render calls: letters, digits and _, e.g. "productCard"'],
    ],
    options: [
      IN_PROJECT,
      ['--dir <path>', 'another folder for the file   (default: src/snippets)'],
      ['--skip-test', 'no unit test'],
      DRY_RUN,
    ],
    examples: ['fudic g snippet ui productCard --project ui', 'fudic g snippet fields textField'],
  },
  'generate api': {
    usage: 'fudic generate api <piece>',
    about: `Gives a route or a component that already exists its server: the .fudapi beside
it, its handler in src/server and the <link rel="server"> in its place.`,
    args: [['<piece>', 'the .fud of a route or a component, or the folder of a component,\nrelative to the project: "src/components/ui-cart" or "src/routes/about.fud"']],
    options: [IN_APP, DRY_RUN, FORCE],
    examples: ['fudic g api src/components/shop-cart', 'fudic g api src/routes/about.fud --project web'],
  },
  'generate showcase': {
    usage: 'fudic generate showcase [<library>]',
    about: `Writes a page per component with a block per case of its fixture, and an index.
In a workspace, in an app that uses <library>; in an app on its own, under
src/routes/showcase. Run it again whenever a fixture changes: it rewrites its own pages.`,
    args: [['<library>', 'in a workspace, the library to show: "ui"']],
    options: [['--app <name>', 'the app that shows it   (default: showcase)'], DRY_RUN],
    examples: ['fudic g showcase ui', 'fudic g showcase'],
  },
  'generate error-page': {
    usage: 'fudic generate error-page [--layout <path|href>]',
    about: `Writes the error page of the project, a page that links a layout like every other.
In an app it is src/routes/_error.fud and links the layout g page would choose for it;
in a library, src/_error.fud, linking the library's src/layouts/_layout.fud: every app
that depends on the library and has no _error.fud of its own paints its errors with it.
With no layout to link, it writes nothing and says how to create one.`,
    args: [],
    options: [
      IN_PROJECT,
      ['--layout <path|href>', "this layout instead: a path from where you run the command, or a library's href, e.g. @shop/ui/layouts/main.fud"],
      DRY_RUN,
      FORCE,
    ],
    examples: ['fudic g error-page --project ui', 'fudic g error-page'],
  },
  'generate sw': {
    usage: 'fudic generate sw',
    about: `Gives an app the Service Worker it started without: sw.json, what it caches, and
sw.headers, the headers of /fudic-sw.js — the two files fudic new --sw writes. The build
emits the worker from them. A file already there is kept; a library has none.`,
    args: [],
    options: [IN_APP, DRY_RUN, FORCE],
    examples: ['fudic g sw', 'fudic g sw --project admin'],
  },
  'generate term': {
    usage: 'fudic generate term <kind> <name>',
    alias: 'fudic g t',
    about: `Writes a step of your own for .fudspec criteria in fudic/terms/<kind>/<name>.js,
for what the stock steps do not say.`,
    args: [
      ['<kind>', 'given (how it starts), when (what the user does) or then (what is checked)'],
      ['<name>', 'what the criteria write, in kebab-case: "cart-has"'],
    ],
    options: [
      ['--param <name>:<type>', 'a parameter, in order; repeatable. <type>: element, number, string, token'],
      IN_PROJECT,
      DRY_RUN,
      FORCE,
    ],
    examples: ['fudic g term then cart-has --param count:number', 'fudic g t when log-in'],
  },
  add: {
    usage: 'fudic add <module>',
    about: `Adds to a project you already have an optional module of fudic, a library of the
workspace, or where it is deployed, and installs it. fudic add agent <agent> writes the file
where a coding agent finds the fudic MCP server: claude, vscode, cursor, windsurf, antigravity,
gemini or codex. fudic add cloudflare makes the app ready for fudic deploy; a connector
someone else wrote is added by its package name, once installed.`,
    args: [
      [
        '<module>',
        `di (services), forms, http (a chain for the server functions, in src/http.fudapi),
i18n (translations), the name of a library of the workspace, agent <agent>, or a deploy
target: cloudflare, static, or the package of a connector you installed`,
      ],
    ],
    options: [
      IN_PROJECT,
      ['--locales <a,b>', 'with i18n: the languages of the app, the first one that of the code'],
      ['--site <url>', 'with i18n: the public origin of the app (default: https://example.com)'],
      ['--only', 'with agent: take the server out of the files of the other agents, Claude Code\'s included'],
      ['--group <name>', 'with a deploy target: the apps of one group go out together (default: the app\'s id)'],
      DRY_RUN,
    ],
    examples: ['fudic add ui --project web', 'fudic add i18n --locales es,en', 'fudic add cloudflare --group shop'],
  },
  dev: {
    usage: 'fudic dev',
    about: `Serves every app of the workspace on one port, each under its base URL, while you
work on them: "/" is one app, "/admin/" another. In an app, that app alone.`,
    args: [],
    options: [
      ['--project <name>', 'only that app'],
      ['--port <n>', 'the port   (default: 5173)'],
      ['--https', 'serve in HTTPS and HTTP/2 with the certificate of fudic cert'],
    ],
    examples: ['fudic dev', 'fudic dev --project admin', 'fudic dev --port 3000', 'fudic dev --https'],
  },
  preview: {
    usage: 'fudic preview',
    about: `The same as fudic dev, with each app's build: what you would deploy. Build first
with fudic build.`,
    args: [],
    options: [
      ['--project <name>', 'only that app'],
      ['--port <n>', 'the port   (default: 4173)'],
      ['--https', 'serve in HTTPS and HTTP/2 with the certificate of fudic cert'],
    ],
    examples: ['fudic preview', 'fudic build && fudic preview', 'fudic preview --port 8080', 'fudic preview --https'],
  },
  cert: {
    usage: 'fudic cert',
    about: `Makes the development certificate for localhost, once for every project, and says
where it is and whether this system trusts it. fudic dev --https and fudic preview --https
serve with it. It lives in ~/.fudic/https/ and is good for localhost alone.`,
    args: [],
    options: [
      ['--trust', 'make this system and its browsers trust it (the system may ask you first)'],
      ['--check', 'only say whether it exists, until when, and whether it is trusted; exit 1 if not'],
      ['--clean', 'take it out of every trust store and delete it'],
      ['--export <folder>', 'copy localhost.crt and localhost.key there, for another tool'],
    ],
    examples: ['fudic cert --trust', 'fudic cert --check', 'fudic cert --export ./certs'],
  },
  build: {
    usage: 'fudic build',
    about: `Builds the app you are in into its dist/, or every app of the workspace from its
root, one after another. A library is built by the apps that use it. When the build
fails, it says why and where, without the stack of Vite.`,
    args: [],
    options: [['--project <name>', 'only that app']],
    examples: ['fudic build', 'fudic build --project admin'],
  },
  deploy: {
    usage: 'fudic deploy',
    about: `Builds and publishes every app whose fudic.json has "deploy", group by group: the
apps of one group go out together. With --project, the whole group of that app. The session
is the platform's own (wrangler login, or CLOUDFLARE_API_TOKEN). After publishing it says
the version published and the command that undoes it, when the platform has them.`,
    args: [],
    options: [
      ['--project <name>', 'only the group of that app'],
      ['--env <name>', 'publish to that environment of the platform instead of the default (on Cloudflare, one the Wrangler file declares)'],
      ['--dry-run', 'build and prepare everything, publish nothing, and say what it would publish'],
      ['--json', 'write only the result, as JSON, on stdout: each group with its URLs, version and undo'],
    ],
    examples: ['fudic deploy', 'fudic deploy --project admin --dry-run', 'fudic deploy --env staging', 'fudic deploy --json'],
  },
  test: {
    usage: 'fudic test',
    about: `Runs the unit tests (src/**/*.test.ts) of the project you are in, or of every
project from the root of the workspace.`,
    args: [],
    options: [['--project <name>', 'only that app or library']],
    examples: ['fudic test', 'fudic test --project ui'],
  },
  spec: {
    usage: 'fudic spec',
    about: `Runs the .fudspec criteria of the project you are in in a browser — of its
components, its pages and its flows — or those of every project from the root of
the workspace.`,
    args: [],
    options: [['--project <name>', 'only that app or library']],
    examples: ['fudic spec', 'fudic spec --project ui'],
  },
  fmt: {
    usage: 'fudic fmt [path…]',
    about: `Formats .fud, .fudspec and .fudapi files in place: the ones under each path, or
under the folder you are in.`,
    args: [],
    options: [
      ['--check', 'write nothing; fail when a file is not formatted (for CI)'],
      ['--print-width <n>', 'the column lines wrap at   (default: 100)'],
      ['--tab-width <n>', 'spaces per indentation level   (default: 2)'],
      ['--use-tabs', 'indent with tabs'],
      ['--quote <double|single>', 'the quote around attributes   (default: double)'],
      ['--end-of-line <lf|crlf|auto>', 'the line ending   (default: lf)'],
    ],
    examples: ['fudic fmt', 'fudic fmt src --check'],
  },
  translate: {
    usage: 'fudic translate',
    about: `Extracts the texts of the app to translate into src/locales/<locale>/, one file
per source file, for each locale of fudic.json. What you translated is kept.`,
    args: [],
    options: [IN_APP],
    examples: ['fudic translate', 'fudic translate --project web'],
  },
  approve: {
    usage: 'fudic approve <piece>',
    about: `Approves a component's or a route's criteria and props: writes it in the piece's
.fudlog with your git name and the hash of its .fudspec and fixture. Touching
either afterwards expires the approval.`,
    args: [['<piece>', "a component's or a route's .fud, or its folder"]],
    options: [DRY_RUN],
    examples: ['fudic approve src/components/acme-button', 'fudic approve src/routes/blog/index.fud'],
  },
  accept: {
    usage: 'fudic accept <piece> "<text>"',
    about: `Records that the client accepted a piece, in its .fudlog, and tags the commit
you are on as accepted/<name>/<date>.`,
    args: [
      ['<piece>', "a component's or a route's .fud, or its folder"],
      ['<text>', 'what the client said'],
    ],
    options: [DRY_RUN],
    examples: ['fudic accept src/components/acme-button "Client accepted it"', 'fudic accept src/routes/blog "Approved in the demo" --dry-run'],
  },
  guide: {
    usage: 'fudic guide list | fudic guide eject [piece…] | fudic guide show',
    about: `The style guide a project receives, file by file. list shows each piece of
@fudic/guide, what it paints and where it comes from. eject copies pieces into the
project's folder of pieces (src/guide/ unless its fudic.json names another), with the
icons they name: each copy replaces the guide's file of the same name, in the page and
in every component, and the rest keep coming from @fudic/guide. Without names, in a
terminal, it lets you choose. In a workspace it extracts into the library that declares
"guide": { "pieces" } (libs/brand), unless --project names another. show starts fudic dev
and points at /_guide: the guide as the project's pages receive it, brand and extracted
pieces included, with each colour's contrast. Only fudic dev serves that page.`,
    args: [['[piece…]', 'the names fudic guide list shows: input, tokens, base, guide…']],
    options: [
      ['--all', 'every file of the guide'],
      ['--project <name>', 'the project to list, extract into or show'],
      ['--port <n>', 'show: the port to serve on (5173)'],
      ['--json', 'list: the files as JSON'],
      ['--force', 'eject: overwrite a piece already extracted'],
      DRY_RUN,
    ],
    examples: ['fudic guide list', 'fudic guide eject input tokens', 'fudic guide eject', 'fudic guide eject --all --project web', 'fudic guide show'],
  },
  history: {
    usage: 'fudic history <piece>',
    about: `Shows what the history of a piece says now: whether its approval still holds,
and whether its tests and criteria passed with the files as they are.`,
    args: [['<piece>', "a component's or a route's .fud, or its folder"]],
    options: [['--json', 'the whole state, as JSON']],
    examples: ['fudic history src/components/acme-button', 'fudic history src/routes/blog --json'],
  },
};

/** The column the alias starts at, and the one an option's description starts at. */
const ALIAS_COLUMN = 56;
const OPTION_COLUMN = 17;

export function commandHelp(topic: Topic): string {
  const help = HELP[topic];
  const head = help.alias === undefined ? help.usage : `${help.usage.padEnd(ALIAS_COLUMN)}alias: ${help.alias}`;
  const sections = [head, help.about];

  if (help.args.length > 0) {
    const width = Math.max(...help.args.map(([name]) => name.length)) + 3;
    sections.push(help.args.map(([name, text]) => `${name.padEnd(width)}${text.split('\n').join(`\n${' '.repeat(width)}`)}`).join('\n'));
  }
  if (help.options.length > 0) {
    sections.push(['Options', ...help.options.map(([flag, text]) => `  ${flag.padEnd(OPTION_COLUMN)}  ${text}`)].join('\n'));
  }
  sections.push(['Examples', ...help.examples.map((example) => `  ${example}`)].join('\n'));
  return `${sections.join('\n\n')}\n`;
}
