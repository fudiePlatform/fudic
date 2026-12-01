/**
 * `nodeApp`: the app, the build's files and the error page, in that order (finding 12), as a
 * `node:http` listener or a Connect middleware.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as listen, request, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/index.js';
import { nodeApp } from '../src/node/index.js';
import { errorModule, pageModule, testApp } from './helpers.js';

let dir: string;
const servers: Server[] = [];

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'fudic-app-'));
  writeFileSync(join(dir, 'logo.svg'), '<svg></svg>');
});

afterAll(() => {
  for (const server of servers) server.close();
  rmSync(dir, { recursive: true, force: true });
});

/** `handler` on a port of its own: its origin. */
async function serve(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<string> {
  const server = listen(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${String((server.address() as { port: number }).port)}`;
}

function ask(origin: string, path: string, accept = 'text/html'): Promise<{ status: number; type: string | undefined; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(`${origin}${path}`, { headers: { accept } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, type: res.headers['content-type'], body }));
    });
    req.on('error', reject);
    req.end();
  });
}

const app = (prepare?: () => Promise<void>) =>
  createServer(
    testApp({ routes: [{ pattern: '/', module: pageModule() }], errorPages: { '': errorModule() } }),
    prepare === undefined ? {} : { prepare },
  );

describe('nodeApp (finding 12)', () => {
  it('a page, then a file of the build even when a tab asks for HTML, then the error page', async () => {
    const origin = await serve(nodeApp(app(), dir));
    expect(await ask(origin, '/')).toMatchObject({ status: 200, body: expect.stringContaining('http://127.0.0.1') });
    expect(await ask(origin, '/logo.svg')).toEqual({ status: 200, type: 'image/svg+xml', body: '<svg></svg>' });
    const missing = await ask(origin, '/nope');
    expect(missing.status).toBe(404);
    expect(missing.body).toContain('"status":404');
  });

  it('as a listener, what is no navigation ends as a bare 404, and an error as a 500', async () => {
    expect(await ask(await serve(nodeApp(app(), dir)), '/nope.js', '*/*')).toEqual({ status: 404, type: undefined, body: '' });
    const failing = app(() => Promise.reject(new Error('refused')));
    expect((await ask(await serve(nodeApp(failing, dir)), '/')).status).toBe(500);
  });

  it('as a middleware, what nobody answered goes on to next, and so does an error', async () => {
    const seen: unknown[] = [];
    const through = (server: ReturnType<typeof app>) =>
      serve((req, res) =>
        nodeApp(server, dir)(req, res, (error) => {
          seen.push(error);
          res.writeHead(418).end();
        }),
      );
    expect((await ask(await through(app()), '/nope.js', '*/*')).status).toBe(418);
    expect((await ask(await through(app(() => Promise.reject(new Error('refused')))), '/')).status).toBe(418);
    expect(seen).toEqual([undefined, new Error('refused')]);
  });
});
