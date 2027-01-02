/**
 * The codes whose text depends on their data: every variant of every one, called with the data
 * its emitter passes, and the words that tell that variant apart. A code that picks its message
 * by a discriminant is one function with several sentences, and each sentence is a branch the
 * catalogue has to answer for.
 */

import { describe, expect, it } from 'vitest';
import * as c from '../src/index.js';
import { span, type FudDiagnostic } from '../src/index.js';

const S = span(0, 1);
const F = 'src/a.fud';

/** `[diagnostic, words only that variant says]`. */
const CASES: readonly (readonly [FudDiagnostic, string])[] = [
  [c.FUD0071({ span: S, body: 'switch' }), "expected '{' to open the @switch body"],
  [c.FUD0071({ span: S, body: 'block' }), "expected '{' to open the block body"],
  [c.FUD0072({ span: S, body: 'switch' }), "unclosed @switch body: expected '}'"],
  [c.FUD0072({ span: S, body: 'block' }), "unclosed block: expected '}'"],
  [c.FUD0099({ span: S, binding: 'event' }), 'event binding has no event name after `@`'],
  [c.FUD0099({ span: S, binding: 'property' }), 'property binding has no property name after `.`'],
  [c.FUD0099({ span: S, binding: 'delegate' }), 'delegation marker has no name after `delegate:`'],
  [c.FUD0131({ span: S, kind: 'unclosed', blocks: 2 }), '2 block(s) left unclosed'],
  [c.FUD0131({ span: S, kind: 'unmatched' }), 'unmatched }'],
  [c.FUD0151({ span: S, missing: 'html' }), 'A layout must have an <html> root'],
  [c.FUD0151({ span: S, missing: 'head-body' }), 'A layout must have <head> then <body> inside <html>'],
  [c.FUD0155({ span: S, kind: 'order' }), 'Top-level order must be link → @code → head → host'],
  [c.FUD0155({ span: S, kind: 'head' }), 'A component has at most one <head> fragment'],
  [c.FUD0156({ span: S, problem: 'missing' }), 'exactly one custom-element host wrapper'],
  [c.FUD0156({ span: S, problem: 'several' }), 'exactly one root host wrapper'],
  [c.FUD0156({ span: S, problem: 'no-hyphen' }), 'must be a custom element (contain a hyphen)'],
  [c.FUD0158({ span: S, problem: 'missing' }), 'requires shadowrootmode="open"'],
  [c.FUD0158({ span: S, problem: 'not-open' }), 'closed is out of v1'],
  [c.FUD0170({ span: S, detail: 'Unexpected token' }), 'Unexpected token'],
  [c.FUD0291({ span: S, by: 'emit' }), 'this expression cannot be subscribed'],
  [c.FUD0291({ span: S, by: 'analysis' }), 'an event handler must be a reference, a call, a lambda or a function'],
  [c.FUD0295({ span: S, name: 'cart-ad', closest: 'cart-add' }), 'did you mean "cart-add"?'],
  [c.FUD0295({ span: S, name: 'checkout' }), 'bus:checkout never fires'],
  [c.FUD0620({ pattern: '/boom', reason: 'boom' }), '/boom failed to prerender: boom'],
  [c.FUD0620({ pattern: '/boom', reason: 'boom', at: 'src/server/boom.ts:4:9' }), '(at src/server/boom.ts:4:9)'],
  [c.FUD0360({ file: F, problem: 'malformed', name: 'id' }), `Malformed route param segment "[id]" in ${F}`],
  [c.FUD0360({ file: F, problem: 'duplicate', name: 'id' }), `Duplicate route param ":id" in ${F}`],
  [c.FUD0390({ file: F, problem: 'not-json', reason: 'eof' }), `${F} is not valid JSON: eof`],
  [c.FUD0390({ file: F, problem: 'no-shell' }), 'must be an object with a "shell" array'],
  [c.FUD0390({ file: F, problem: 'resource', name: 'img' }), 'resource "img" needs a pattern and a valid policy'],
  [c.FUD0392({ file: F, where: 'load', ttl: 'x' }), 'the ttl "x" of the load line is invalid'],
  [c.FUD0392({ file: F, where: 'resource', name: 'img', ttl: 3 }), 'resource "img" has an invalid ttl "3"'],
  [c.FUD0420({ span: S, role: 'route' }), 'A route declares exactly one layout'],
  [c.FUD0420({ span: S, role: 'document' }), 'A document declares at most one layout'],
  [c.FUD0421({ span: S, kind: 'order' }), 'layout link → component links → @code → head → markup'],
  [c.FUD0421({ span: S, kind: 'head' }), 'A route has at most one <head> fragment'],
  [c.FUD0421({ span: S, kind: 'nested-section' }), '@section must be a top-level node of the route'],
  [c.FUD0423({ span: S, path: '/l.fud' }), 'a layout must contain @RenderBody(): /l.fud'],
  [c.FUD0423({ span: S }), 'where does the route go?'],
  [c.FUD0449({ file: 'l.fud' }), '"l.fud" is not a layout'],
  [c.FUD0449({ file: 'l.fud', missing: true }), '--layout l.fud: no such file (a path from where the command runs'],
  [c.FUD0433({ span: S, problem: 'section-name' }), '@RenderSection(name) expects a bare identifier'],
  [c.FUD0433({ span: S, problem: 'missing-name' }), '@section expects a name'],
  [c.FUD0433({ span: S, problem: 'arguments', directive: '@RenderBody', allowed: [] }), '@RenderBody() takes no arguments'],
  [c.FUD0433({ span: S, problem: 'arguments', directive: '@RenderSection', allowed: ['slot', 'required'] }), 'the named arguments `slot:` and `required:`'],
  [c.FUD0433({ span: S, problem: 'colon', directive: '@RenderSection', key: 'slot' }), "expected ':' after `slot`"],
  [c.FUD0433({ span: S, problem: 'slot', directive: '@RenderSection' }), '`slot` takes a string literal'],
  [c.FUD0433({ span: S, problem: 'required', directive: '@RenderSection' }), '`required` takes `true` or `false`'],
  [c.FUD0440({ tag: 'card', suggestion: 'ui-card' }), '(e.g. "ui-card")'],
  [c.FUD0440({ tag: '', suggestion: 'shop-card' }), 'invalid custom element name "": it must be kebab-case and contain a hyphen (e.g. "shop-card")'],
  [c.FUD0443({ file: F, target: 'directory' }), 'already exists and is not empty'],
  [c.FUD0443({ file: F, target: 'file' }), `${F} already exists; pass --force`],
  [c.FUD0446({ name: 'pie', available: ['cabecera'] }), '@RenderSection(pie); it declares: cabecera'],
  [c.FUD0446({ name: 'pie', available: [] }), 'the layout declares no @RenderSection(pie)'],
  [c.FUD0448({ problem: 'flag-needs-value', name: 'in' }), 'flag --in needs a value'],
  [c.FUD0448({ problem: 'unknown-flag', name: 'zz' }), 'unknown flag --zz'],
  [c.FUD0448({ problem: 'unknown-command', command: 'zz' }), 'unknown command "zz"'],
  [c.FUD0448({ problem: 'quote-style', value: 'zz' }), 'unknown quote style "zz"'],
  [c.FUD0448({ problem: 'line-terminator', value: 'zz' }), 'unknown line terminator "zz"'],
  [c.FUD0448({ problem: 'print-width' }), '--print-width needs a number'],
  [c.FUD0448({ problem: 'tab-width' }), '--tab-width needs a number'],
  [c.FUD0448({ problem: 'port' }), '--port needs a number'],
  [c.FUD0452({ base: '/admin/', app: 'admin' }), 'app "admin" is already served at /admin/: two apps cannot share a base URL'],
  [c.FUD0453(), 'no app to serve here'],
  [c.FUD0454({ app: 'web' }), 'app "web" has no build to preview: run pnpm build first'],
  [c.FUD0448({ problem: 'add-needs-module' }), 'fudic add needs to know what to add'],
  [c.FUD0455({ module: 'uii', libraries: ['ui', 'kit'] }), 'fudic cannot add "uii": it adds di, forms, http, i18n or a library of the workspace (ui, kit)'],
  [c.FUD0455({ module: 'uii', libraries: [] }), 'fudic cannot add "uii": it adds di, forms, http, i18n'],
  [c.FUD0456({ problem: 'name', name: 'a-b' }), 'invalid stylesheet name "a-b": letters, digits and _, starting with a letter, and no hyphen'],
  [c.FUD0456({ problem: 'taken', name: 'theme', path: 'theme.css' }), 'the project already has a stylesheet "theme" (theme.css)'],
  [c.FUD0457({ kind: 'service', name: 'Cart' }), 'invalid service name "Cart": kebab-case, starting with a letter, e.g. "shopping-cart"'],
  [c.FUD0448({ problem: 'new-needs-name' }), 'fudic new needs a project name'],
  [c.FUD0448({ problem: 'needs-argument', command: 'accept', what: 'what the client said' }), 'fudic accept needs what the client said'],
  [c.FUD0448({ problem: 'package-manager', value: 'zz' }), 'unknown package manager "zz"'],
  [c.FUD0448({ problem: 'generate-needs-type' }), 'fudic generate needs to know what to generate'],
  [c.FUD0448({ problem: 'generate-needs-name', type: 'page' }), 'fudic generate page needs a name'],
  [c.FUD0448({ problem: 'unknown-type', type: 'zz' }), 'fudic does not generate "zz"'],
  [c.FUD0448({ problem: 'generate-test' }), 'fudic does not generate "test" on its own'],
  [c.FUD0448({ problem: 'term-block', value: 'thn' }), 'unknown block "thn": expected given, when or then'],
  [c.FUD0448({ problem: 'rule-runs', value: 'nope' }), 'unknown place to run "nope": expected both, server or remote'],
  [c.FUD0448({ problem: 'flow-name', value: 'Alta' }), 'invalid flow name "Alta": lowercase words joined by hyphens, like alta-de-usuario'],
  [c.FUD0448({ problem: 'route-segment', part: '[', route: '/a/[' }), 'invalid route segment "[" in "/a/["'],
  [c.FUD0448({ problem: 'unexpected-argument', command: 'translate', value: 'x' }), 'fudic translate takes no argument: "x"'],
  [c.FUD0451({ line: 'pnpm i', status: null }), 'could not run `pnpm i`: is it installed and on your PATH?'],
  [c.FUD0451({ line: 'pnpm i', status: 1 }), '`pnpm i` exited with code 1'],
  [c.FUD0458({ what: 'snippet', name: 'my-card' }), 'invalid snippet name "my-card"'],
  [c.FUD0458({ what: 'file', name: 'Ui' }), 'invalid snippet file "Ui"'],
  [c.FUD0459({ file: F, reason: 'taken', name: 'card' }), 'already declares the snippet "card"'],
  [c.FUD0459({ file: F, reason: 'not-snippets', name: 'card' }), 'is not a snippet file'],
  [c.FUD0482({ span: S, error: new Error('boom') }), 'The formatter could not finish: boom'],
  [c.FUD0482({ span: S, error: 'bang' }), 'The formatter could not finish: bang'],
  [c.FUD0592({ span: S }), '`submit`, `reset`, `button` and `image`'],
  [c.FUD0596({ span: S, name: 'error' }), 'e.g. `error="@f.title"`'],
  [c.FUD0596({ span: S, name: 'summary' }), 'e.g. `summary="@f"`'],
  [c.FUD0598({ span: S, node: 'f', reason: 'loop', attr: 'error' }), 'a `error` marker cannot sit inside a loop'],
  [c.FUD0598({ span: S, node: 'f', reason: 'second' }), '`f` already has a marker in this component'],
  [c.FUD0599({ span: S, attr: 'error' }), 'a `error` marker must be empty, or have one expression inside, and,'],
  [c.FUD0599({ span: S, attr: 'summary' }), 'a `summary` marker must be empty and,'],
  [c.FUD0662({ span: S, name: 'x', available: ['item'] }), 'this loop declares `item`'],
  [c.FUD0662({ span: S, name: 'x', available: [] }), 'this loop declares no binding to delegate'],
  [c.FUD0665({ span: S, event: 'focus', substitute: 'focusin' }), 'never be delegated, use `@focusin`'],
  [c.FUD0665({ span: S, event: 'scroll' }), '`scroll` does not bubble, so it can never be delegated'],
  [c.FUD0667({ span: S, name: 'id' }), 'the names of the events it serves: `delegate:id="click"`'],
  [c.FUD0667({ span: S, name: '' }), 'the names of the events it serves: `delegate:name="click"`'],
  [c.FUD1380({ span: S, event: 'click', name: 'p' }), 'Delegate it: put the handler on an element outside the loop, pass it `p`, and mark this element with `delegate:p`'],
  [c.FUD1380({ span: S, event: 'click' }), 'pass it `name`, and mark this element with `delegate:name`'],
  [c.FUD1380({ span: S, event: 'focus', substitute: 'focusin' }), 'an `@focus` inside a loop adds one listener per item. Delegate it (use `@focusin`):'],
  [c.FUD0700({ span: S, kind: 'statement' }), 'declares its props and nothing else'],
  [c.FUD0700({ span: S, kind: 'reactive', name: 'n' }), '`n` has no half of client'],
  [c.FUD0702({ span: S, name: 'title', type: 'string' }), 'requires the prop `title`: string and'],
  [c.FUD0702({ span: S, name: 'title' }), 'requires the prop `title` and'],
  [c.FUD0720({ span: S, binding: 'class' }), 'write the class where it applies'],
  [c.FUD0720({ span: S, binding: 'style' }), 'style it with `:host([…])`'],
  [c.FUD0725({ file: F, problem: 'unreadable', reason: 'EACCES' }), 'fudic.json could not be read: EACCES'],
  [c.FUD0725({ file: F, problem: 'not-json', reason: 'eof' }), 'fudic.json is not valid JSON: eof'],
  [c.FUD0725({ file: F, problem: 'not-object' }), 'fudic.json must be a JSON object'],
  [c.FUD0725({ file: F, problem: 'string-field', field: 'id', pattern: '/x/', note: 'n' }), 'fudic.json "id" must be a string matching /x/ (n)'],
  [c.FUD0725({ file: F, problem: 'kind' }), 'fudic.json "kind" must be "app" or "lib"'],
  [c.FUD0725({ file: F, problem: 'style-array', field: 'styles' }), 'a sheet for every component goes in'],
  [c.FUD0725({ file: F, problem: 'style-not-object', field: 'styles' }), 'fudic.json "styles" must be an object of "name": "path"'],
  [c.FUD0725({ file: F, problem: 'style-entry', field: 'styles', name: 'a-b', pattern: '/x/' }), '"styles.a-b" must be a path'],
  [c.FUD0725({ file: F, problem: 'flag', field: 'prefix', value: 'A', pattern: '/x/' }), '--prefix "A" is not usable in fudic.json'],
  [c.FUD0725({ file: F, problem: 'locales', reason: 'it is empty' }), 'fudic.json "locales" must be a non-empty array of distinct BCP 47 tags: it is empty'],
  [
    c.FUD0725({ file: F, problem: 'source-locale', value: 'fr', locales: ['en', 'es'] }),
    'fudic.json "sourceLocale" must be one of "locales" (en, es); it is "fr"',
  ],
  [
    c.FUD0725({ file: F, problem: 'i18n-meta', reason: '"txt" is not "text" or "url"' }),
    'fudic.json "i18nMeta" must be { "text"?: ["og:title", …], "url"?: ["og:url", …] }, the name or property of each <meta>, each in one list: "txt" is not "text" or "url"',
  ],
  [c.FUD0725({ file: F, problem: 'site', reason: 'it has a path' }), 'fudic.json "site" must be the origin of an http(s) URL, like "https://example.com": it has a path'],
  [c.FUD0725({ file: F, problem: 'folder', field: 'server', reason: 'it is absolute' }), 'fudic.json "server" must be a folder inside the project, like "src/server": it is absolute'],
  [c.FUD0725({ file: F, problem: 'guide', reason: '"sheet" or "pieces" is missing' }), 'fudic.json "guide" must be { "sheet": "guide.css" } (a whole guide) or { "pieces": "src/guide" } (files that replace the guide\'s), with an optional "icon" and paths inside the project: "sheet" or "pieces" is missing'],
  [c.FUD0725({ file: F, problem: 'early-hints' }),'fudic.json "earlyHints" must be true or false'],
  [c.FUD0725({ file: F, problem: 'prefix-first-locale' }),'fudic.json "prefixFirstLocale" must be true or false'],
  [c.FUD0725({ file: F, problem: 'css' }), 'fudic.json "css" must be "inline" (the CSS inside the page) or "link" (a file per sheet)'],
  [c.FUD0725({ file: F, problem: 'deploy', reason: 'it is not an object' }), 'fudic.json "deploy" must be { "target": "<target>", "group"?: "name", "<target>"?: { … } }: it is not an object'],
  [c.FUD0740({ file: F, name: 'theme', entry: 'x.css', problem: 'missing' }), '"x.css" does not exist.'],
  [c.FUD0740({ file: F, name: 'theme', entry: 'x.css', problem: 'unreadable', reason: 'EISDIR' }), 'could not be read: EISDIR'],
  [c.FUD0741({ file: F, where: 'project', name: 'theme' }), 'is both in "globalStyles" and in "styles"'],
  [c.FUD0741({ file: F, where: 'chain', name: 'theme', first: 'a/package.json' }), '"a/package.json" and'],
  [c.FUD0744({ span: S, name: 'x', choosable: [] }), ', and it declares none'],
  [c.FUD0744({ span: S, name: 'x', choosable: ['a', 'b'] }), 'its fudic.json (a, b)'],
  [c.FUD0760({ file: F, reason: 'not-installed', href: '@acme/ui/x.fud' }), 'names a package that is not installed'],
  [c.FUD0760({ file: F, reason: 'not-exported', href: '@acme/ui/x.fud', pkg: '@acme/ui' }), 'the package "@acme/ui" is installed but does not publish'],
  [c.FUD0761({ span: S, kind: 'link', tag: 'x-a', defined: '/a.fud', path: '/b.fud' }), 'two files define the tag "x-a": /a.fud and /b.fud'],
  [c.FUD0761({ kind: 'library', tag: 'x-a', library: '@acme/ui', file: 'a.fud' }), 'the library "@acme/ui" already defines "x-a" (a.fud)'],
  [c.FUD0782({ project: 'web', names: [] }), '--project web: no such project — there are none here'],
  [c.FUD0782({ project: 'web', names: ['a', 'b'] }), '; there is: a, b'],
  [c.FUD0784({ file: F, taken: 'name', name: 'web', at: 'apps/web' }), 'a project named "web" is already at apps/web'],
  [c.FUD0784({ file: F, taken: 'directory', at: 'apps/web' }), 'apps/web is already a fudic project'],
  [c.FUD0785({ name: 'ui', problem: 'missing', libraries: [] }), 'no such project in the workspace; this workspace has no libraries'],
  [c.FUD0785({ name: 'ui', problem: 'app', libraries: ['kit'] }), 'that is an app, and an app exports nothing; libraries: kit'],
  [c.FUD0802({ file: F, what: 'piece', url: '/r.js', pkg: '@fudic/core' }), 'the output already holds "/r.js" with different bytes'],
  [c.FUD0802({ file: F, what: 'map', url: '/r.js', pkg: '@fudic/core' }), 'the source map of "/r.js"'],
  [c.FUD0820({ span: S, keyword: '@snippet', text: '' }), '@snippet expects a name'],
  [c.FUD0820({ span: S, keyword: '@snippet', text: 'a-b' }), '"a-b" is not a valid snippet name'],
  [c.FUD0823({ span: S, where: 'file' }), 'a file of snippets has no @code'],
  [c.FUD0823({ span: S, where: 'snippet' }), 'a @snippet has no @code'],
  [c.FUD0826({ span: S, name: 'card' }), 'no snippet called "card" is in scope'],
  [c.FUD0826({ span: S, name: 'card', namespace: 'ui' }), '"ui" declares no snippet called "card"'],
  [c.FUD0828({ span: S, name: 'card', param: '', index: 0 }), 'is missing "argument 1"'],
  [c.FUD0828({ span: S, name: 'card', param: 'title', index: 0 }), 'is missing "title"'],
  [c.FUD0829({ span: S, name: 'card', count: 1 }), '@render card takes 1 argument'],
  [c.FUD0829({ span: S, name: 'card', count: 2 }), '@render card takes 2 arguments'],
  [c.FUD0834({ span: S, name: 'card', where: 'file' }), 'this file declares two snippets called "card"'],
  [c.FUD0834({ span: S, name: 'card', where: 'scope', first: 'a.fud', second: 'b.fud' }), "in this file's scope: a.fud and b.fud"],
  [c.FUD0836({ span: S, problem: 'no-href' }), '<link rel="snippet"> requires a static href'],
  [c.FUD0836({ span: S, problem: 'unresolved', href: './x.fud' }), 'no file for "./x.fud"'],
  [c.FUD0836({ span: S, problem: 'empty', path: '/x.fud' }), '/x.fud declares no @snippet'],
  [c.FUD0890({ span: S, names: ['pie'] }), 'the section `pie`: declare it with'],
  [c.FUD0890({ span: S, names: ['cabecera', 'pie'] }), 'the sections `cabecera`, `pie`: declare them with'],
  [c.FUD0895({ span: S, form: 'group' }), 'an argument written `@( … )` is that group'],
  [c.FUD0895({ span: S, form: 'path' }), 'an argument after a bare `@` is a name or a path'],
  [c.FUD1020({ span: S, problem: 'not-literal' }), '`t()` takes a string literal as its first argument'],
  [c.FUD1020({ span: S, problem: 'not-called' }), '`t` is called where its text goes, `t("…")`: passed as a value it has no message'],
  [c.FUD1020({ span: S, problem: 'holes', missing: ['name', 'count'] }), 'a key for every hole of its message: missing `name`, `count`'],
  [c.FUD1063({ span: S, keyword: 'type' }), '`type` needs a name'],
  [c.FUD1063({ span: S, keyword: 'validity', values: ['rules', 'interacted'] }), '`validity` needs a value: `rules`, `interacted`'],
  [c.FUD1080({ span: S, name: 'requird', what: 'rule', candidates: [] }), 'unknown rule `requird`'],
  [
    c.FUD1080({ span: S, name: 'required', what: 'rule', candidates: [], missing: { pkg: '@fudic/forms', add: 'fudic add forms' } }),
    'rule `required` comes with @fudic/forms, which is not installed: run `fudic add forms`',
  ],
  [c.FUD1489({ span: S, text: '80kb', rule: 'max-length' }), '`80kb` is a size, and `max-length` does not measure files'],
  [c.FUD1080({ span: S, name: 'requird', what: 'rule', candidates: ['required', 'require'] }), 'did you mean `required`, `require`?'],
  [c.FUD1083({ span: S, rule: 'min', type: 'str', accepts: ['f64'] }), 'does not apply to a `str` field'],
  [c.FUD1083({ span: S, rule: 'min', type: 'str', accepts: ['f64'], under: 'argument' }), 'does not apply to a `str` argument'],
  [c.FUD1065({ span: S, word: 'x', parent: 'paths', expected: [] }), '`x` is not valid under `paths`: nothing goes below it'],
  [c.FUD1065({ span: S, word: 'x', parent: 'chain', expected: ['use', 'skip'] }), 'expected one of `use`, `skip`'],
  [c.FUD1110({ span: S, region: 'server' }), '`@server` no longer exists: declare `load`'],
  [c.FUD1110({ span: S, region: 'client' }), 'the whole `@code` is browser code'],
  [c.FUD1111({ span: S, href: '', problem: 'missing' }), 'needs an `href` to the `.fudapi` it links'],
  [c.FUD1111({ span: S, href: './r.ts', problem: 'extension' }), 'links a `.fudapi`, not "./r.ts"'],
  [c.FUD1111({ span: S, href: './r.fudapi', problem: 'not-found' }), '"./r.fudapi" does not exist'],
  [c.FUD1113({ span: S, name: 'save' }), 'is declared again in the `@code`'],
  [c.FUD1113({ span: S, name: 'save', other: './b.fudapi' }), 'given by two linked `.fudapi`: this one and "./b.fudapi"'],
  [c.FUD1200({ route: '/missing', status: null }), 'the page /missing did not answer'],
  [c.FUD1200({ route: '/missing', status: 404 }), 'the page /missing answered 404'],
  [c.FUD1220({ file: 'src/a.fudlog', span: S, reason: 'unknown event `garbage`' }), 'a history line cannot be read: unknown event `garbage`'],
  [c.FUD1221({ file: 'src/a.css' }), 'src/a.css is not a component or a route'],
  [c.FUD1222({ file: F }), 'src/a.fud has no criteria to approve'],
  [c.FUD1240({ file: 'src/layouts/_layout.fud' }), 'src/layouts/_layout.fud is not a route or a component: only they have a server'],
  [c.FUD1241({ file: 'libs/ui/src/components/ui-card/ui-card.fud' }), 'belongs to a library: its server is not generated yet'],
  [c.FUD1242({ file: 'libs/ui' }), 'libs/ui has no component with a fixture: nothing to show'],
  [c.FUD1400({ file: '../x' }), '../x is outside the project: only files inside it can be read or written'],
  [c.FUD1401({ file: F, reason: 'missing' }), 'src/a.fud does not exist'],
  [c.FUD1401({ file: F, reason: 'binary' }), 'src/a.fud is not a text file'],
  [c.FUD1402({ file: F, old: 'a', found: 0 }), 'src/a.fud does not contain "a": nothing was written'],
  [c.FUD1402({ file: F, old: 'a', found: 2 }), 'src/a.fud contains "a" 2 times: nothing was written'],
  [c.FUD1403({ topic: 'react', topics: ['overview', 'view'] }), 'there is no guide topic "react"; the topics are overview, view, or a code such as FUD0540'],
  [c.FUD1404({ folder: 'demo' }), 'demo is not a fudic project: there is no fudic.json in it or above it'],
  [c.FUD1405({ name: 'acme-buton' }), 'nothing in the project is called acme-buton'],
  [c.FUD1405({ name: 'acme-buton', closest: 'acme-button' }), 'nothing in the project is called acme-buton; did you mean acme-button?'],
  [c.FUD1406(), 'cloudflared is not installed: there is no public URL, the server goes on locally'],
  [c.FUD1414({ file: F }), 'src/a.fud is locked: only the user can reopen it'],
  [c.FUD1407({ file: F, phase: 'red' }), 'src/a.fud is not done: its red phase is not finished'],
  [c.FUD1420({ file: F, piece: 'acme-button', reason: 'boom' }), 'acme-button threw while rendering: boom'],
  [c.FUD1421({ tag: 'acme-button', name: 'big', cases: ['primary', 'disabled'] }), 'the fixture of acme-button has no case "big"; its cases are: primary, disabled'],
  [c.FUD1422({ url: '/productos/:id', paths: [] }), '/productos/:id is not a concrete URL of a route'],
  [c.FUD1422({ url: '/productos/:id', paths: ['/productos/1', '/productos/2'] }), 'try one of: /productos/1, /productos/2'],
  [c.FUD1423({ fn: 'routes/products.save' }), 'routes/products.save has no handler yet'],
  [c.FUD1424({ reason: 'port in use' }), 'the preview did not start: port in use'],
  [c.FUD1425({ reason: 'boom' }), 'the server failed while previewing: boom'],
  [c.FUD1425({ reason: 'bang', file: F }), 'the server failed while previewing: bang'],
  [c.FUD1426({ file: F, reason: 'route' }), 'it is a route, and only a component has a look'],
  [c.FUD1426({ file: F, reason: 'no-fixture' }), `nothing to look at in ${F}: it has no fixture`],
  [c.FUD1426({ file: F, reason: 'no-cases' }), 'its fixture has no cases'],
  [c.FUD1427({ file: F }), `the look of ${F} as it is now was never shown: run fudic_look first`],
  [c.FUD1428({ prop: 'onClick' }), 'the prop onClick is not JSON, so it cannot be rendered in the browser'],
  [c.FUD1480({ span: S, where: 'an argument of a get' }), '`file` is not allowed as an argument of a get; use `post`'],
  [c.FUD1480({ span: S, where: 'a query parameter' }), '`file` is not allowed as a query parameter'],
  [c.FUD1481({ span: S, where: 'load' }), '`load` reaches a `file`'],
  [c.FUD1481({ span: S, where: 'paths' }), '`paths` reaches a `file`'],
  [c.FUD1482({ span: S }), 'a file field has no initial value: it starts empty (`null`, or `[]` for `file[]`)'],
  [c.FUD1483({ span: S, where: 'rule' }), 'a rule cannot take a file'],
  [c.FUD1483({ span: S, where: 'fails' }), 'a failure cannot take a file'],
  [c.FUD1484({ span: S }), 'the input has `multiple` and its field is `file`'],
  [c.FUD1485({ span: S }), 'the field is `file[]` and the input has no `multiple`'],
  [c.FUD1486({ span: S, field: 'str', fileInput: true }), 'a file input bound to something that is not a file: the field is `str`'],
  [c.FUD1486({ span: S, field: 'file', fileInput: false }), 'a `file` field needs `<input type="file">`'],
  [c.FUD1487({ span: S, text: '2mo' }), '`2mo` is a size with an unknown unit'],
  [c.FUD1488({ file: 'fudic.json', field: 'serve.trustProxy', expected: 'true or false' }), 'fudic.json: `serve.trustProxy` has to be true or false'],
  [c.FUD1488({ file: 'fudic.json', field: 'serve.uploads.maxFileSize', expected: 'a size' }), '`serve.uploads.maxFileSize` has to be a size'],
  [c.FUD1540({ file: F, problem: 'line' }), 'this line is not a header'],
  [c.FUD1540({ file: F, problem: 'continuation', name: 'X-Custom' }), 'X-Custom is not a header fudic can continue'],
  [c.FUD1540({ file: F, problem: 'continuation' }), ' is not a header fudic can continue'],
  [c.FUD1540({ file: F, problem: 'no-path' }), 'needs a path above it'],
  [c.FUD1540({ file: F, problem: 'path' }), 'only assets.headers has paths'],
  [c.FUD1540({ file: F, problem: 'empty' }), 'this path has no headers below it'],
  [c.FUD1540({ file: F, problem: 'unreadable', name: 'EACCES' }), `${F} could not be read: EACCES`],
  [c.FUD1540({ file: F, problem: 'unreadable' }), `${F} could not be read: `],
  [c.FUD1541({ file: F, name: 'X-A', problem: 'repeated' }), 'X-A is written twice'],
  [c.FUD1541({ file: F, name: 'X-A', problem: 'ascii' }), 'outside printable ASCII'],
  [c.FUD1541({ file: F, name: 'X A', problem: 'token' }), '"X A" is not a header name'],
  [c.FUD1542({ file: F, name: 'Link', problem: 'header' }), 'Link is sent by fudic itself'],
  [c.FUD1542({ file: F, name: '/fudic-sw.js', problem: 'path' }), '/fudic-sw.js is served by fudic with its own headers'],
  [c.FUD1543({ file: F, name: 'X-A', value: '', expected: 'a value' }), 'X-A has no value'],
  [c.FUD1543({ file: F, name: 'Cross-Origin-Opener-Policy', value: 'same-site', expected: 'same-origin' }), 'does not accept "same-site": expected same-origin'],
  [c.FUD1546({ file: F, text: "'nonce-abc'", problem: 'literal' }), 'fixes the nonce for every response'],
  [c.FUD1546({ file: F, text: '{other}', problem: 'unknown' }), '{other} is not a placeholder'],
  [c.FUD1546({ file: F, text: '{nonce}', problem: 'file' }), 'is filled only in page.headers'],
  [c.FUD1546({ file: F, text: '{nonce}', problem: 'misplaced' }), "goes only inside 'nonce-{nonce}'"],
  [c.FUD1547({ file: F, directive: 'script-src', source: "'unsafe-eval'" }), "'unsafe-eval' in script-src lets in more"],
  [c.FUD1547({ file: F, directive: 'frame-ancestors' }), 'the policy has no frame-ancestors'],
  [c.FUD1154({ span: S, tag: 'app-alert', props: ['text'] }), '<app-alert> needs the prop `text`'],
  [c.FUD1154({ span: S, tag: 'app-alert', props: ['text', 'tone'] }), '<app-alert> needs the props `text`, `tone`'],
  [c.FUD1155({ span: S, name: 'titel', slots: ['title', 'footer'] }), 'its slots are "title", "footer"'],
  [c.FUD1155({ span: S, name: 'nada', slots: [] }), 'not inside a component with named slots'],
  [c.FUD1550({ file: F, problem: 'max-age' }), 'at least 31536000'],
  [c.FUD1550({ file: F, problem: 'subdomains' }), 'preload needs includeSubDomains'],
  [c.FUD1554({ file: F, reason: 'lib' }), 'a library is not served'],
  [c.FUD1554({ file: F, reason: 'no-sw' }), 'the app has no sw.json'],
  [c.FUD1561({ span: S, hook: 'beforeCreate', role: 'route' }), 'beforeCreate never runs in a route: a route always comes painted from the server, so it hydrates and is never created; use beforeHydrate'],
  [c.FUD1561({ span: S, hook: 'afterCreate', role: 'layout' }), 'afterCreate never runs in a layout: a layout always comes painted from the server, so it hydrates and is never created; use afterHydrate'],
  [c.FUD1591({ span: S, problem: 'twice' }), 'the page already has a <link rel="stylesheet" href="fudic:css">: a page has one stylesheet, keep one marker'],
  [c.FUD1591({ span: S, problem: 'outside-layout' }), 'goes directly inside the <head> of a layout'],
  [c.FUD0790({ agents: ['claude', 'cursor'] }), 'fudic add agent needs the agent to configure: it writes the MCP file of claude, cursor'],
  [c.FUD0790({ agent: 'emacs', agents: ['claude'] }), 'fudic add agent does not know "emacs"'],
  [c.FUD1429({ tag: 'app-card', missing: ['title'], fixture: true }), 'without its required prop title: paint a case of its fixture ("fixture": "base") or give it in "props"'],
  [c.FUD1429({ tag: 'app-card', missing: ['title', 'price'], fixture: false }), 'without its required props title, price: give them in "props"'],
  [c.FUD1430({ file: F, tag: 'app-card', asked: 'vip', groups: ['basic'] }), 'has no services "vip"; its groups are: basic'],
  [c.FUD1430({ file: F, tag: 'app-card', asked: 'vip', groups: [] }), 'its groups are: (none)'],
  [c.FUD1430({ file: F, tag: 'app-card', case: 'full', groups: ['a', 'b'] }), 'has 2 groups of services and none is named after the case "full": give one of them (a, b), or name one after the case'],
  [c.FUD1430({ file: F, tag: 'app-card', groups: ['a', 'b'] }), 'has 2 groups of services and none was given: give one of them (a, b)'],
];

describe('every variant says its own sentence', () => {
  for (const [d, words] of CASES) {
    it(`${d.code}: ${words}`, () => {
      expect(d.message).toContain(words);
    });
  }

  it('and no two variants of one code say the same thing', () => {
    const byCode = new Map<string, string[]>();
    for (const [d] of CASES) byCode.set(d.code, [...(byCode.get(d.code) ?? []), d.message]);
    for (const [, messages] of byCode) expect(new Set(messages).size).toBe(messages.length);
  });
});

describe('the three constructors keep the place and drop the data', () => {
  it('a source diagnostic with no file and with related locations', () => {
    const related = [{ span: span(5, 6), message: 'declared here' }];
    expect(c.FUD0051({ span: S, name: 'p', related })).toEqual({
      severity: 'error',
      code: 'FUD0051',
      message: c.FUD0051({ span: S, name: 'p' }).message,
      span: S,
      related,
    });
  });

  it('a file diagnostic with no span', () => {
    expect(c.FUD0443({ file: F, target: 'file' })).not.toHaveProperty('span');
  });

  it('a project diagnostic has neither file nor span', () => {
    expect(Object.keys(c.FUD0451({ line: 'x', status: 1 })).sort()).toEqual(['code', 'message', 'severity']);
  });
});

describe('FUD1425 keeps the place where the server failed, when there is one', () => {
  it('no file: a project diagnostic', () => {
    expect(Object.keys(c.FUD1425({ reason: 'boom' })).sort()).toEqual(['code', 'message', 'severity']);
  });

  it('a file and no span: the file alone', () => {
    const d = c.FUD1425({ reason: 'boom', file: F });
    expect(d).toMatchObject({ file: F });
    expect(d).not.toHaveProperty('span');
  });

  it('a file and a span: both', () => {
    expect(c.FUD1425({ reason: 'boom', file: F, span: S })).toMatchObject({ file: F, span: S });
  });
});

describe('FUD1500 on a header, and from fudic g spec about the routes folder', () => {
  it('a span: on the header', () => {
    expect(c.FUD1500({ span: S, route: '/x' })).toEqual({ severity: 'error', code: 'FUD1500', message: 'no page `/x`: the routes folder has no page by that path', span: S });
  });

  it('the routes folder and no span: the file alone', () => {
    const d = c.FUD1500({ file: 'src/routes', route: '/x' });
    expect(d).toMatchObject({ code: 'FUD1500', file: 'src/routes' });
    expect(d).not.toHaveProperty('span');
  });
});

describe('FUD1516 and FUD1517: a route painted with its fixture', () => {
  it('a name the group does not have, and a fixture that is not there', () => {
    expect(c.FUD1516({ file: F, group: 'data', name: 'x', available: ['a', 'b'] })).toEqual({ severity: 'error', code: 'FUD1516', message: 'the fixture has no data "x"; it has: [a, b]', file: F });
    expect(c.FUD1517({ file: F })).toEqual({ severity: 'error', code: 'FUD1517', message: `the route has no fixture: ${F} is not there`, file: F });
  });
});

describe('SDD-89: the open guide', () => {
  it('FUD1590 names the stray sheet and the pieces folder', () => {
    expect(c.FUD1590({ file: 'src/guide/tag.css', folder: 'src/guide' })).toEqual({
      severity: 'warning',
      code: 'FUD1590',
      message:
        'src/guide/tag.css replaces no file of the style guide and no guide.css in "src/guide" imports it: ' +
        'name it after the file it replaces, or import it from an extracted guide.css',
      file: 'src/guide/tag.css',
    });
  });

  it('FUD1591 is an error over the marker, in both cases', () => {
    expect(c.FUD1591({ span: S, problem: 'twice' })).toMatchObject({ severity: 'error', code: 'FUD1591', span: S });
    expect(c.FUD1591({ span: S, problem: 'outside-layout' }).message).toContain('fudic:css');
  });

  it('FUD1592 names the file and both packages, and says which one wins', () => {
    expect(c.FUD1592({ file: 'apps/web/fudic.json', name: 'input.css', first: '@s/a', second: '@s/b' })).toEqual({
      severity: 'error',
      code: 'FUD1592',
      message:
        '"@s/a" and "@s/b" both extract input.css and neither depends on the other: ' +
        '"@s/b" wins for now; keep the piece in one of them, or extract it in this project',
      file: 'apps/web/fudic.json',
    });
  });

  it('FUD1593 names the unknown name and the names the guide has', () => {
    const d = c.FUD1593({ name: 'nope', names: ['tokens', 'input', 'button'] });
    expect(d).toMatchObject({ severity: 'error', code: 'FUD1593' });
    expect(d.message).toBe('the style guide has no "nope"; it has: tokens, input, button');
  });

  it('FUD1594 says to use --project', () => {
    const d = c.FUD1594();
    expect(d).toMatchObject({ severity: 'error', code: 'FUD1594' });
    expect(d.message).toContain('--project <name>');
  });

  it('FUD1595 says to give names or --all', () => {
    const d = c.FUD1595();
    expect(d).toMatchObject({ severity: 'error', code: 'FUD1595' });
    expect(d.message).toContain('name them');
    expect(d.message).toContain('--all');
  });
});

describe('publishing (SDD-92 §3.9)', () => {
  it('FUD1610: no app with deploy, or one that deploys to static', () => {
    expect(c.FUD1610({ reason: 'none' })).toMatchObject({ code: 'FUD1610', severity: 'error' });
    expect(c.FUD1610({ reason: 'none' }).message).toContain('found no app with "deploy" in its fudic.json: add one with `fudic add <target>`');
    expect(c.FUD1610({ reason: 'static', app: 'tienda' }).message).toBe(
      'tienda deploys to "static": its dist/ is ready for any file server, and there is nothing for fudic deploy to publish',
    );
  });

  it('FUD1614 names the group, the base and both apps', () => {
    const d = c.FUD1614({ group: 'g', base: '/', apps: ['a', 'b'] });
    expect(d).toMatchObject({ code: 'FUD1614', severity: 'error' });
    expect(d.message).toBe('a and b go out together in group "g" and both live at "/": give one of them another base');
  });

  it('FUD1615 says what is missing and the command that installs it', () => {
    const d = c.FUD1615({ target: 'cloudflare', missing: '@fudic/cloudflare', install: 'fudic add cloudflare' });
    expect(d).toMatchObject({ code: 'FUD1615', severity: 'error' });
    expect(d.message).toBe('deploying to "cloudflare" needs @fudic/cloudflare, which the project does not have: run `fudic add cloudflare`');
  });

  it('FUD1620 says the header, both values and the pattern', () => {
    const d = c.FUD1620({ header: 'X-A', page: '1', asset: '2', pattern: '/**' });
    expect(d).toMatchObject({ code: 'FUD1620', severity: 'error' });
    expect(d.message).toContain('X-A is "1" in page.headers and "2" in assets.headers (/**)');
  });
});

describe('the contract of a connector (SDD-94 §3.5)', () => {
  it('FUD1630: the package, its version, both numbers and what to update', () => {
    const lower = c.FUD1630({ name: '@acme/fudic-host', version: '1.2.0', contract: 0, expected: 1 });
    expect(lower).toMatchObject({ code: 'FUD1630', severity: 'error' });
    expect(lower.message).toBe('connector @acme/fudic-host 1.2.0 speaks contract 0 and this fudic speaks 1: update @acme/fudic-host');
    expect(c.FUD1630({ name: 'x', version: '', contract: 2, expected: 1 }).message).toBe('connector x speaks contract 2 and this fudic speaks 1: update fudic');
  });

  it('FUD1631: the environment, the file and the ones it declares', () => {
    const d = c.FUD1631({ env: 'staging', file: 'wrangler.jsonc', declared: ['dev', 'qa'] });
    expect(d).toMatchObject({ code: 'FUD1631', severity: 'error' });
    expect(d.message).toBe('environment "staging" is not declared in wrangler.jsonc: it declares dev, qa');
    expect(c.FUD1631({ env: 'staging', file: 'wrangler.jsonc', declared: [] }).message).toBe(
      'environment "staging" is not declared in wrangler.jsonc: it declares none; add it under "env"',
    );
  });

  it('FUD0447 and FUD1615 say connector', () => {
    expect(c.FUD0447({ target: 'netlifyy', available: ['static', 'cloudflare'] }).message).toContain("connector 'netlifyy' is not available");
    expect(c.FUD1615({ target: 'cloudflare', missing: '@fudic/cloudflare', install: 'fudic add cloudflare' }).message).not.toContain('adapter');
  });
});

describe('the Cloudflare connector (SDD-92 §3.9)', () => {
  it('FUD1612: too many rules, or a line too long', () => {
    expect(c.FUD1612({ problem: 'rules', group: 'g', rules: 101, max: 100 }).message).toContain('need 101 rules in _headers, and Cloudflare takes 100');
    expect(c.FUD1612({ problem: 'line', group: 'g', pattern: '/*', length: 2001, max: 2000 }).message).toContain('a header of /* in group "g" is a line of 2001 characters');
    expect(c.FUD1612({ problem: 'order', group: 'g', path: '/2fa', header: 'link', more: 0 }).message).toContain('would send /2fa another link: give');
    expect(c.FUD1612({ problem: 'order', group: 'g', path: '/2fa', header: 'link', more: 2 }).message).toContain('would send /2fa another link (and 2 more): give');
  });

  it('FUD1621 names the group and the files its apps read', () => {
    const d = c.FUD1621({ group: 'shop', files: ['a/wrangler.jsonc', 'b/wrangler.jsonc'] });
    expect(d).toMatchObject({ code: 'FUD1621', severity: 'error' });
    expect(d.message).toBe('the apps of group "shop" read different Wrangler files (a/wrangler.jsonc, b/wrangler.jsonc): a group has one, wrangler.shop.jsonc where its apps meet');
  });

  it('FUD1618: too many files, or one too big', () => {
    expect(c.FUD1618({ problem: 'count', group: 'g', files: 3, max: 2 }).message).toContain('group "g" has 3 files, and a version takes 2');
    expect(c.FUD1618({ problem: 'size', group: 'g', file: '/a.mp4', size: 26 * 1048576, max: 25 * 1048576 }).message).toContain('/a.mp4 of group "g" is 26 MiB');
  });
});

describe('the development certificate and the proxy (SDD-90 §3.7)', () => {
  it('FUD1600 is an error on the file, with the reason', () => {
    const d = c.FUD1600({ file: '~/.fudic/https/localhost.key', reason: 'EACCES' });
    expect(d).toMatchObject({ code: 'FUD1600', severity: 'error', file: '~/.fudic/https/localhost.key' });
    expect(d.message).toContain('EACCES');
  });

  it('FUD1601 is a warning that says how: fudic cert --trust', () => {
    expect(c.FUD1601()).toMatchObject({ code: 'FUD1601', severity: 'warning' });
    expect(c.FUD1601().message).toContain('fudic cert --trust');
  });

  it('FUD1602 is an error with the reason', () => {
    const d = c.FUD1602({ reason: 'CertUtil: The operation was canceled by the user.' });
    expect(d).toMatchObject({ code: 'FUD1602', severity: 'error' });
    expect(d.message).toContain('CertUtil: The operation was canceled by the user.');
  });

  it('FUD1603 is information that says how to install libnss3-tools, and that OpenSSL already trusts', () => {
    expect(c.FUD1603()).toMatchObject({ code: 'FUD1603', severity: 'info' });
    expect(c.FUD1603().message).toContain('libnss3-tools');
    expect(c.FUD1603().message).toContain('OpenSSL');
  });

  it('FUD1604 is a warning in the conditional: turn it on only if a TLS proxy sits in front', () => {
    const d = c.FUD1604();
    expect(d).toMatchObject({ code: 'FUD1604', severity: 'warning' });
    expect(d.message).toContain('Requests carry proxy headers but serve.trustProxy is off');
    expect(d.message).toContain('If a proxy that terminates TLS sits in front, turn serve.trustProxy on');
    expect(d.message).toContain('would let any client fake the protocol and host');
  });
});
