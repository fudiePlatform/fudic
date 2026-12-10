/**
 * `X-Fudic-Http2` (SDD-90 §3.6, criterion 12): behind a proxy it trusts, an app sends its `103` to
 * a navigation the proxy says comes over HTTP/2; without `trustProxy`, the header does not count.
 * Through a real Node HTTP/1.1 server, as the app sits behind `fudic preview --https`.
 */

import { createServer as createHttpServer, request, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ManifestHeaders } from '@fudic/transport';
import { createServer, type ServerOptions } from '../src/index.js';
import { nodeMiddleware, wantsEarlyHints } from '../src/node/index.js';
import { pageModule, testApp } from './helpers.js';

const req = (headers: IncomingHttpHeaders, httpVersionMajor = 1) => ({ httpVersionMajor, headers }) as never;
const NAVIGATE = { 'sec-fetch-mode': 'navigate' };

describe('wantsEarlyHints with trustProxy (§3.6)', () => {
  it('criterion 12: X-Fudic-Http2: 1 on an HTTP/1.1 navigation counts only with trustProxy', () => {
    expect(wantsEarlyHints(req({ ...NAVIGATE, 'x-fudic-http2': '1' }), true)).toBe(true);
    expect(wantsEarlyHints(req({ ...NAVIGATE, 'x-fudic-http2': '1' }), false)).toBe(false);
    expect(wantsEarlyHints(req({ ...NAVIGATE, 'x-fudic-http2': '1' }))).toBe(false);
  });

  it('any other value, or no header, is not HTTP/2', () => {
    expect(wantsEarlyHints(req({ ...NAVIGATE, 'x-fudic-http2': '0' }), true)).toBe(false);
    expect(wantsEarlyHints(req({ ...NAVIGATE, 'x-fudic-http2': 'true' }), true)).toBe(false);
    expect(wantsEarlyHints(req(NAVIGATE), true)).toBe(false);
  });

  it('still a navigation only', () => {
    expect(wantsEarlyHints(req({ 'sec-fetch-mode': 'cors', 'x-fudic-http2': '1' }), true)).toBe(false);
    expect(wantsEarlyHints(req({ 'x-fudic-http2': '1' }, 2), true)).toBe(false);
  });

  it('a real HTTP/2 navigation, with or without trustProxy, as before', () => {
    expect(wantsEarlyHints(req(NAVIGATE, 2), false)).toBe(true);
    expect(wantsEarlyHints(req(NAVIGATE, 2), true)).toBe(true);
  });
});

describe('the server says whether it trusts the proxy', () => {
  it('trustProxy true only when created with it', () => {
    expect(createServer(testApp(), { trustProxy: true }).trustProxy).toBe(true);
    expect(createServer(testApp(), { trustProxy: false }).trustProxy).toBe(false);
    expect(createServer(testApp()).trustProxy).toBe(false);
  });
});

describe('behind fudic preview --https, through a real server (criteria 9, 12 and 18)', () => {
  const HEADERS: ManifestHeaders = {
    page: { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload', 'Referrer-Policy': 'strict-origin-when-cross-origin' },
    sw: {},
    assets: [],
  };
  const open: Server[] = [];

  afterEach(async () => {
    for (const server of open.splice(0)) await new Promise((resolve) => server.close(resolve));
  });

  async function serve(options: ServerOptions): Promise<number> {
    const app = testApp({ headers: HEADERS, routes: [{ pattern: '/', module: pageModule(), hints: ['</a.js>; rel=modulepreload', '</b.css>; rel=preload; as=style'] }] });
    const middleware = nodeMiddleware(createServer(app, options));
    const server = createHttpServer((rq, rs) => middleware(rq, rs, () => rs.writeHead(404).end()));
    open.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return (server.address() as AddressInfo).port;
  }

  /** What the proxy sends for an HTTP/2 navigation of the browser. */
  const PROXIED = { accept: 'text/html', 'sec-fetch-mode': 'navigate', host: 'localhost:4173', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'localhost:4173', 'x-fudic-http2': '1' };

  function ask(port: number, headers: Record<string, string>): Promise<{ informational: { status: number; headers: IncomingHttpHeaders }[]; status: number; headers: IncomingHttpHeaders }> {
    return new Promise((resolve, reject) => {
      const informational: { status: number; headers: IncomingHttpHeaders }[] = [];
      const rq = request({ host: '127.0.0.1', port, path: '/', headers, agent: false }, (res) => {
        res.resume();
        res.on('end', () => resolve({ informational, status: res.statusCode ?? 0, headers: res.headers }));
      });
      rq.on('information', (info) => informational.push({ status: info.statusCode, headers: info.headers }));
      rq.on('error', reject);
      rq.end();
    });
  }

  it('criteria 10 and 12: with trustProxy, the 103 with the page’s links, then the 200', async () => {
    const answer = await ask(await serve({ trustProxy: true, onWarning: () => undefined }), PROXIED);
    expect(answer.informational.map((i) => i.status)).toEqual([103]);
    expect(String(answer.informational[0]!.headers.link)).toContain('</a.js>; rel=modulepreload');
    expect(String(answer.informational[0]!.headers.link)).toContain('</b.css>; rel=preload; as=style');
    expect(answer.status).toBe(200);
  });

  it('criterion 9: with trustProxy, the page carries Strict-Transport-Security', async () => {
    const answer = await ask(await serve({ trustProxy: true }), { ...PROXIED, host: 'shop.test', 'x-forwarded-host': 'shop.test' });
    expect(answer.headers['strict-transport-security']).toBe('max-age=63072000; includeSubDomains; preload');
  });

  it('never from this machine: the browser would keep it for fudic dev over http', async () => {
    const port = await serve({ trustProxy: true });
    for (const host of ['localhost:4173', 'app.localhost:4173', '127.0.0.1:4173', '[::1]:4173']) {
      const answer = await ask(port, { ...PROXIED, host, 'x-forwarded-host': host });
      expect(answer.headers['strict-transport-security'], host).toBeUndefined();
      expect(answer.headers['referrer-policy'], host).toBe('strict-origin-when-cross-origin');
    }
  });

  it('criterion 18: with trustProxy, FUD1604 is never said', async () => {
    const onWarning = vi.fn();
    const port = await serve({ trustProxy: true, onWarning });
    await ask(port, PROXIED);
    await ask(port, PROXIED);
    expect(onWarning).not.toHaveBeenCalled();
  });

  it('criterion 12: without trustProxy, no 103 for X-Fudic-Http2, no HSTS, and FUD1604 once', async () => {
    const onWarning = vi.fn();
    const port = await serve({ onWarning });
    const first = await ask(port, PROXIED);
    await ask(port, PROXIED);
    expect(first.informational).toEqual([]);
    expect(first.status).toBe(200);
    expect(first.headers['strict-transport-security']).toBeUndefined();
    expect(onWarning).toHaveBeenCalledTimes(1);
    expect(onWarning.mock.calls[0]![0]).toMatchObject({ code: 'FUD1604' });
  });

  it('with trustProxy but no X-Fudic-Http2 (HTTP/1.1 to the proxy): no 103', async () => {
    const { 'x-fudic-http2': _h2, ...http1 } = PROXIED;
    const answer = await ask(await serve({ trustProxy: true }), http1);
    expect(answer.informational).toEqual([]);
    expect(answer.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });
});
