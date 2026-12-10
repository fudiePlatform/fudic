/**
 * A form's `.fudapi` edited while `fudic dev` runs (finding 75): taking a rule off a field, or
 * putting it back, paints the whole page again, not one cut after its `<head>`.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AddressInfo } from 'node:net';
import { fudic } from '../src/index.js';
import { httpAlias, writeHttpTypecheckConfig } from './helpers/http-project.js';

const LAYOUT = '<!DOCTYPE html>\n<html>\n<head>@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';

/** The form of the tutorial `validation`, `alias` with its `required` or without it. */
const signup = (aliasRequired: boolean): string => `form signupForm
  name  str = ""
    required
  alias  str = ""
${aliasRequired ? '    required\n' : ''}    min-length 3    "At least {n} characters."
  age  u8
    required
    min 18    "You must be at least {n}."
  summary
    require same-as-name  empty alias or alias != name  "The alias cannot be your name."

messages
  required  "This field is required."
  range     "Between {min} and {max}."
`;

const PAGE = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="server" href="../forms/signup.fudapi">
<head><title>Home</title></head>
<h1>Sign up</h1>
<form control=@signupForm>
  <input id="alias" type="text" control=@signupForm.alias>
  <small error=@signupForm.alias></small>
  <div summary=@signupForm></div>
  <button type="submit">Sign up</button>
</form>
`;

/** `@fudic/http` and `@fudic/forms` installed as a workspace links them: the index reads their `fudapi/`. */
function install(root: string): void {
  writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { '@fudic/http': '0.0.0', '@fudic/forms': '0.0.0' } }));
  mkdirSync(join(root, 'node_modules', '@fudic'), { recursive: true });
  for (const name of ['http', 'forms']) {
    symlinkSync(fileURLToPath(new URL(`../../${name}`, import.meta.url)), join(root, 'node_modules', '@fudic', name), 'junction');
  }
}

let root: string;
let server: ViteDevServer;
let origin: string;
/** What dev told the browser. */
const sent: unknown[] = [];

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'fudic-form-reload-'));
  writeHttpTypecheckConfig(root);
  install(root);
  const files: Record<string, string> = {
    'src/layouts/_layout.fud': LAYOUT,
    'src/forms/signup.fudapi': signup(true),
    'src/routes/index.fud': PAGE,
    'fudic.json': JSON.stringify({ id: 'test' }),
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  server = await createServer({
    root,
    logLevel: 'silent',
    resolve: { alias: httpAlias },
    plugins: [fudic({ liveCheck: false })],
    server: { port: 0 },
  });
  await server.listen();
  origin = `http://localhost:${(server.httpServer!.address() as AddressInfo).port}`;
  const send = server.ws.send.bind(server.ws);
  server.ws.send = ((payload: unknown) => {
    sent.push(payload);
    send(payload as never);
  }) as typeof server.ws.send;
}, 120000);

afterAll(async () => {
  await server.close();
});

const home = async (): Promise<string> => (await fetch(`${origin}/`, { headers: { accept: 'text/html' } })).text();

/**
 * Writes the contract and tells the watcher, as an editor's save does, and waits for the reload
 * dev sends once it has read it: the request after that is the one the browser makes.
 */
const save = async (aliasRequired: boolean): Promise<void> => {
  const file = join(root, 'src/forms/signup.fudapi');
  sent.length = 0;
  writeFileSync(file, signup(aliasRequired));
  server.watcher.emit('change', file);
  await expect.poll(() => sent.some((p) => (p as { type?: string }).type === 'full-reload'), { timeout: 10000 }).toBe(true);
};

/** The page as a whole: its form, its button and the end of the document. */
const whole = (html: string): boolean => html.includes('<form') && html.includes('Sign up</button>') && html.trimEnd().endsWith('</html>');

describe('a form contract edited while dev runs (finding 75)', () => {
  it('the page is whole before the edit', async () => {
    expect(whole(await home())).toBe(true);
  });

  it('taking `required` off a field reloads the whole page', async () => {
    await save(false);
    expect(whole(await home())).toBe(true);
    expect(whole(await home())).toBe(true);
  });

  it('putting it back reloads the whole page too', async () => {
    await save(true);
    expect(whole(await home())).toBe(true);
  });
});
