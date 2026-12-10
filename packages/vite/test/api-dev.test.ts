/**
 * SDD-60 in a real Vite dev server: the root is loaded the first time a request needs it, the
 * types are written at start, an edit of a handler is seen without a restart, and the errors of
 * the registry go to the overlay.
 *
 * - Criterion 16: without `.handle`, a 404 whose `detail` names the function, the `<id>` and the
 *   folder.
 * - Criterion 17: two implementations of one piece answer 500 and reach the overlay.
 * - Criterion 22: with `"server": "src/backend"`, that folder answers and `src/server` is not loaded.
 * - SDD-80, criterion 6: the question of a `runs remote` rule answers in dev too.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type AddressInfo } from 'node:net';
import { fudic } from '../src/index.js';
import { binInit, binProblem, binValue, type Ty } from './helpers/fud-bin.js';
import { httpAlias, writeHttpTypecheckConfig } from './helpers/http-project.js';

const API = `load ssr
  n  i32

get hello
  -> str

get nobody
`;

/** The layout every page links (SDD-88): the smallest one, so the body is the page's markup. */
const BARE_LAYOUT = '<!DOCTYPE html>\n<html>\n<head>@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';

const PAGE = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="server" href="./home.fudapi">
<head><title>x</title></head>
<p>n = @data.n</p>
`;

/** The canonical texts of SDD-67 §4.3 of these functions: the signatures a page sends. */
const STR = 'route()|query()|body()|->str';
const NONE = 'route()|query()|body()|->';

const DUP_API = `get twice
  -> str
`;

const handler = (text: string) =>
  `import { hello, load } from 'fudic:routes/home';\nload.handle(() => ({ n: 3 }));\nhello.handle(() => '${text}');\n`;

interface Running {
  readonly root: string;
  readonly server: ViteDevServer;
  readonly origin: string;
  readonly sent: unknown[];
}

async function start(files: Readonly<Record<string, string>>): Promise<Running> {
  const root = mkdtempSync(join(tmpdir(), 'fudic-api-dev-'));
  writeHttpTypecheckConfig(root);
  for (const [path, text] of Object.entries({ 'src/layouts/_layout.fud': BARE_LAYOUT, 'src/routes/home.fudapi': API, 'src/routes/home.fud': PAGE, ...files })) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const server = await createServer({
    root,
    logLevel: 'silent',
    resolve: { alias: httpAlias },
    plugins: [fudic({ liveCheck: false })],
    server: { port: 0 },
  });
  await server.listen();
  const sent: unknown[] = [];
  const send = server.ws.send.bind(server.ws);
  server.ws.send = ((payload: unknown) => {
    sent.push(payload);
    send(payload as never);
  }) as typeof server.ws.send;
  return { root, server, origin: `http://localhost:${(server.httpServer!.address() as AddressInfo).port}`, sent };
}

let app: Running;
let moved: Running;

beforeAll(async () => {
  [app, moved] = await Promise.all([
    start({
      'src/routes/dup.fudapi': DUP_API,
      'src/server/home.ts': handler('hola'),
      'src/server/dup-a.ts': "import { twice } from 'fudic:routes/dup';\ntwice.handle(() => 'a');\n",
      'src/pipes/truncar.fudapi': 'pipe truncar\n  on str\n  max u32\n',
      'src/rules/empty.fudapi': '# Nothing yet.\n',
      'src/rules/people.fudapi': 'rule alias-taken\n  on field str\n  runs remote\n  fails alias-taken\n',
      'src/server/rules.ts': "import { aliasTaken } from 'fudic:rules/people';\naliasTaken.check((value) => value !== 'admin');\n",
    }),
    start({
      'fudic.json': JSON.stringify({ server: 'src/backend' }),
      'src/backend/home.ts': handler('from backend'),
      'src/server/home.ts': "throw new Error('src/server is not loaded');\n",
    }),
  ]);
}, 180000);

afterAll(async () => {
  await Promise.all([app.server.close(), moved.server.close()]);
});

describe('the question of a remote rule in dev (SDD-80 criterion 6)', () => {
  const QUESTION: Readonly<Record<string, Ty>> = { value: 'str', params: { fields: () => ({}) } };
  const ask = (value: string) =>
    fetch(`${app.origin}/_fudic/rule/rules/people/alias-taken`, binInit('rule(str)|params()|->str?', QUESTION, { value, params: {} }, { method: 'POST' }));

  it('a taken alias answers its code, a free one null', async () => {
    const taken = await ask('admin');
    expect(taken.status).toBe(200);
    expect(await binValue(taken, { opt: 'str' })).toBe('alias-taken');
    expect(await binValue(await ask('pedro'), { opt: 'str' })).toBeUndefined();
  });

  it('a rule nobody declared is a 404 naming no function', async () => {
    const response = await fetch(`${app.origin}/_fudic/rule/rules/people/nobody`, { method: 'POST' });
    expect(response.status).toBe(404);
    expect((await binProblem(response)).detail).toBe('no such remote rule');
  });
});

describe('the functions of a .fudapi in dev', () => {
  it('the types of fudic:<id> are on disk once the server starts', () => {
    expect(readFileSync(join(app.root, '.fudic/api/routes/home.d.ts'), 'utf8')).toContain('declare module "fudic:routes/home"');
  });

  it('a function answers, and the page renders its load', async () => {
    expect(await binValue(await fetch(`${app.origin}/_fudic/fn/routes/home/hello`, binInit(STR)), 'str')).toBe('hola');
    const html = await (await fetch(`${app.origin}/home`, { headers: { accept: 'text/html' } })).text();
    expect(html).toContain('n = 3');
  });

  it('a contract of the browser brings the browser root, served at its own URL', async () => {
    const contract = await (await fetch(`${app.origin}/@id/fudic:routes/home`)).text();
    expect(contract).toContain('import "/fudic-root.browser.js";');
    const browserRoot = await (await fetch(`${app.origin}/fudic-root.browser.js`)).text();
    expect(browserRoot).toContain('the implementations of the browser');
    expect(browserRoot).not.toContain('/src/server/');
  });

  it('a file of only pipes brings no root: one `@(x | p)` loads no src/browser (SDD-71 §3.3)', async () => {
    const pipes = await (await fetch(`${app.origin}/@id/fudic:pipes/truncar`)).text();
    expect(pipes).toContain('export const truncar = { implement:');
    expect(pipes).not.toContain('fudic-root');
    // A file with no declarations is not a file of pipes: it keeps what every contract brings.
    const empty = await (await fetch(`${app.origin}/@id/fudic:rules/empty`)).text();
    expect(empty).toContain('import "/fudic-root.browser.js";');
  });

  it('criterion 16: without .handle, a 404 that says what is missing', async () => {
    const response = await fetch(`${app.origin}/_fudic/fn/routes/home/nobody`, binInit(NONE));
    expect(response.status).toBe(404);
    expect((await binProblem(response)).detail).toBe('nobody of routes/home has no implementation in src/server');
  });

  it('an edit of a handler is seen by the next request', async () => {
    writeFileSync(join(app.root, 'src/server/home.ts'), handler('editado'));
    await expect.poll(async () => binValue(await fetch(`${app.origin}/_fudic/fn/routes/home/hello`, binInit(STR)), 'str'), { timeout: 20000 }).toBe('editado');
  });

  it('criterion 17: two implementations of one piece fail the request and reach the overlay', async () => {
    writeFileSync(join(app.root, 'src/server/dup-b.ts'), "import { twice } from 'fudic:routes/dup';\ntwice.handle(() => 'b');\n");
    await app.server.watcher.emit('add', join(app.root, 'src/server/dup-b.ts'));
    await expect
      .poll(async () => (await fetch(`${app.origin}/_fudic/fn/routes/dup/twice`, binInit(STR))).status, { timeout: 20000 })
      .toBe(500);
    // The root fails to load before any function is found: the dev server's own 500, in text.
    const text = await (await fetch(`${app.origin}/_fudic/fn/routes/dup/twice`, binInit(STR))).text();
    expect(text).toContain('twice of routes/dup is implemented twice: src/server/dup-a.ts, src/server/dup-b.ts');
  });

  it('a new .fudapi rewrites the types and is served', async () => {
    writeFileSync(join(app.root, 'src/routes/extra.fudapi'), 'get ping\n  -> str\n');
    app.server.watcher.emit('add', join(app.root, 'src/routes/extra.fudapi'));
    await expect.poll(() => existsSync(join(app.root, '.fudic/api/routes/extra.d.ts'))).toBe(true);
    expect(app.sent).toContainEqual({ type: 'full-reload', path: '*' });
  });

  it('a .fudapi written in two goes is read whole: the watcher says only the first (finding 67)', async () => {
    const file = join(app.root, 'src/routes/later.fudapi');
    const types = join(app.root, '.fudic/api/routes/later.d.ts');
    writeFileSync(file, '');
    app.server.watcher.emit('add', file);
    // The text a moment later, as `cat >` writes it, with no event of its own.
    await new Promise((resolve) => setTimeout(resolve, 20));
    writeFileSync(file, 'get pong\n  -> str\n');
    await expect.poll(() => existsSync(types) && readFileSync(types, 'utf8').includes('pong')).toBe(true);
  });
});

describe('criterion 22: the folder fudic.json names', () => {
  it('src/backend answers, and src/server is never loaded', async () => {
    expect(await binValue(await fetch(`${moved.origin}/_fudic/fn/routes/home/hello`, binInit(STR)), 'str')).toBe('from backend');
    const response = await fetch(`${moved.origin}/_fudic/fn/routes/home/nobody`, binInit(NONE));
    expect((await binProblem(response)).detail).toBe('nobody of routes/home has no implementation in src/backend');
  });
});
