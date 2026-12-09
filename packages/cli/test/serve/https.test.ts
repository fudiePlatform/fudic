/**
 * SDD-90 §3.5, §4.3, §4.4 — the proxy with `--https`: a real proxy in HTTPS and HTTP/2 with the
 * development certificate, in front of real HTTP servers, asked by an HTTP/2 client as a browser
 * would ask it, and by an HTTP/1.1 one over TLS (criteria 7, 10, 11, 13 in part).
 */

import { createServer, request as httpRequest, type IncomingHttpHeaders, type IncomingMessage, type Server } from 'node:http';
import { connect as h2connect, constants, type ClientHttp2Session, type IncomingHttpHeaders as H2Headers } from 'node:http2';
import { request as httpsRequest } from 'node:https';
import { createServer as createNetServer, type AddressInfo, type Socket } from 'node:net';
import { connect as tlsConnect, type TLSSocket } from 'node:tls';
import { afterEach, describe, expect, it } from 'vitest';
import { generateCertificate } from '../../src/cert/create.js';
import { HTTP2_HEADER, createProxy, downstreamHeaders, earlyHints, upstreamHeaders, type Backend, type ProxyServer } from '../../src/serve/proxy.js';

const TLS = generateCertificate(new Date());

const open: { close(cb: () => void): unknown }[] = [];
const sockets = new Set<Socket>();
const sessions: ClientHttp2Session[] = [];

afterEach(async () => {
  for (const session of sessions.splice(0)) session.destroy();
  for (const socket of sockets) socket.destroy();
  sockets.clear();
  for (const server of open.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()));
});

function listening(server: Server | ProxyServer): Promise<number> {
  open.push(server);
  server.on('connection', (socket: Socket) => sockets.add(socket));
  server.on('secureConnection', (socket: Socket) => sockets.add(socket));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
}

/** An app that answers its name and the headers it was given, as JSON. */
async function echo(name: string, extra: Record<string, string> = {}): Promise<number> {
  return listening(
    createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json', 'x-app': name, ...extra });
      res.end(JSON.stringify({ name, url: req.url, headers: req.headers }));
    }),
  );
}

async function secureProxy(backends: readonly Backend[]): Promise<number> {
  return listening(createProxy(backends, TLS));
}

interface H2Answer {
  readonly status: number;
  readonly headers: H2Headers;
  readonly informational: H2Headers[];
  readonly body: string;
}

/** An HTTP/2 client that trusts the development certificate, as a browser after `--trust`. */
function h2(port: number): ClientHttp2Session {
  const session = h2connect(`https://127.0.0.1:${port}`, { ca: TLS.cert, servername: 'localhost' });
  sessions.push(session);
  return session;
}

function ask2(port: number, path: string, headers: Record<string, string> = {}): Promise<H2Answer> {
  return new Promise((resolve, reject) => {
    const stream = h2(port).request({ ':path': path, ...headers });
    const informational: H2Headers[] = [];
    let response: H2Headers = {};
    let body = '';
    stream.on('headers', (info) => informational.push(info));
    stream.on('response', (h) => (response = h));
    stream.on('data', (chunk: Buffer) => (body += chunk.toString()));
    stream.on('end', () => resolve({ status: Number(response[':status']), headers: response, informational, body }));
    stream.on('error', reject);
    stream.end();
  });
}

interface H1Answer {
  readonly status: number;
  readonly version: string;
  readonly headers: IncomingHttpHeaders;
  readonly informational: number[];
  readonly body: string;
}

/** HTTP/1.1 over TLS: what a client that does not speak HTTP/2 gets (`allowHTTP1`). */
function ask1(port: number, path: string, headers: Record<string, string> = {}): Promise<H1Answer> {
  return new Promise((resolve, reject) => {
    const informational: number[] = [];
    const req = httpsRequest({ host: '127.0.0.1', servername: 'localhost', port, path, ca: TLS.cert, headers, agent: false }, (res: IncomingMessage) => {
      let body = '';
      res.on('data', (chunk: Buffer) => (body += chunk.toString()));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, version: res.httpVersion, headers: res.headers, informational, body }));
    });
    req.on('information', (info) => informational.push(info.statusCode));
    req.on('error', reject);
    req.end();
  });
}

const seen = (answer: { body: string }): { name: string; url: string; headers: IncomingHttpHeaders } => JSON.parse(answer.body);

describe('fudic preview --https: the proxy in HTTPS and HTTP/2 (§4.3)', () => {
  it('criterion 7: the three apps of web/apps, each at its base, over HTTP/2', async () => {
    const front = await secureProxy([
      { base: '/', port: await echo('site') },
      { base: '/mcp/', port: await echo('mcp') },
      { base: '/tutorials/', port: await echo('tutorials') },
    ]);
    for (const [path, name] of [['/', 'site'], ['/mcp/', 'mcp'], ['/tutorials/', 'tutorials']] as const) {
      const answer = await ask2(front, path);
      expect(answer.status).toBe(200);
      expect(seen(answer).name).toBe(name);
      expect(answer.headers['x-app']).toBe(name);
    }
  });

  it('a client that does not speak HTTP/2 gets HTTP/1.1 over the same port', async () => {
    const front = await secureProxy([{ base: '/', port: await echo('site') }]);
    const answer = await ask1(front, '/');
    expect(answer.status).toBe(200);
    expect(answer.version).toBe('1.1');
    expect(seen(answer).name).toBe('site');
  });

  it('a TLS client that does not trust the certificate is refused (the browser warns)', async () => {
    const front = await secureProxy([{ base: '/', port: await echo('site') }]);
    const error = await new Promise<Error>((resolve) => {
      const req = httpsRequest({ host: '127.0.0.1', servername: 'localhost', port: front, path: '/', agent: false }, () => undefined);
      req.on('error', resolve);
      req.end();
    });
    expect((error as NodeJS.ErrnoException).code).toMatch(/SELF_SIGNED|UNABLE_TO_VERIFY|DEPTH_ZERO/u);
  });

  it('/mcp goes to /mcp/, as without --https', async () => {
    const front = await secureProxy([{ base: '/', port: await echo('site') }, { base: '/mcp/', port: await echo('mcp') }]);
    const answer = await ask2(front, '/mcp?x=1');
    expect(answer.status).toBe(301);
    expect(answer.headers.location).toBe('/mcp/?x=1');
  });

  it('404 where no app is served, and 502 when the app is down', async () => {
    const probe = createNetServer();
    const down = await new Promise<number>((resolve) => probe.listen(0, '127.0.0.1', () => resolve((probe.address() as AddressInfo).port)));
    await new Promise((resolve) => probe.close(resolve));
    const front = await secureProxy([{ base: '/admin/', port: down }]);
    expect((await ask2(front, '/other')).status).toBe(404);
    expect((await ask2(front, '/admin/')).status).toBe(502);
  });
});

describe('what the proxy tells the apps (§3.5)', () => {
  it('over HTTP/2: the host the browser asked, https, the client, and X-Fudic-Http2: 1; no pseudo-headers', async () => {
    const front = await secureProxy([{ base: '/', port: await echo('site') }]);
    const { headers } = seen(await ask2(front, '/page?q=1'));
    // The client names the server it means: :authority, not the address it connected to.
    expect(headers.host).toBe(`localhost:${front}`);
    expect(headers['x-forwarded-host']).toBe(`localhost:${front}`);
    expect(headers['x-forwarded-proto']).toBe('https');
    expect(headers['x-forwarded-for']).toMatch(/^(::ffff:)?127\.0\.0\.1$/u);
    expect(headers[HTTP2_HEADER]).toBe('1');
    expect(Object.keys(headers).filter((name) => name.startsWith(':'))).toEqual([]);
  });

  it('the authority the browser used is the host, whatever it connected to', async () => {
    const front = await secureProxy([{ base: '/', port: await echo('site') }]);
    const { headers } = seen(await ask2(front, '/', { ':authority': `localhost:${front}` }));
    expect(headers.host).toBe(`localhost:${front}`);
    expect(headers['x-forwarded-host']).toBe(`localhost:${front}`);
  });

  it('over HTTP/1.1 and TLS: https and the host, and no X-Fudic-Http2', async () => {
    const front = await secureProxy([{ base: '/', port: await echo('site') }]);
    const { headers } = seen(await ask1(front, '/'));
    expect(headers['x-forwarded-proto']).toBe('https');
    expect(headers.host).toBe(`127.0.0.1:${front}`);
    expect(headers[HTTP2_HEADER]).toBeUndefined();
  });

  it('a client cannot claim HTTP/2 itself: its X-Fudic-Http2 is dropped', async () => {
    const front = await secureProxy([{ base: '/', port: await echo('site') }]);
    expect(seen(await ask1(front, '/', { [HTTP2_HEADER]: '1' })).headers[HTTP2_HEADER]).toBeUndefined();
  });

  it('an X-Forwarded-For that came in is kept, with the client after it', async () => {
    const front = await secureProxy([{ base: '/', port: await echo('site') }]);
    expect(seen(await ask2(front, '/', { 'x-forwarded-for': '203.0.113.7' })).headers['x-forwarded-for']).toMatch(/^203\.0\.113\.7, (::ffff:)?127\.0\.0\.1$/u);
  });

  it('criterion 11: without --https the headers go as they came, no X-Forwarded-* added', async () => {
    const front = await listening(createProxy([{ base: '/', port: await echo('site') }]));
    const answer = await new Promise<string>((resolve) => {
      httpRequest({ host: '127.0.0.1', port: front, path: '/', headers: { [HTTP2_HEADER]: '1' } }, (res) => {
        let body = '';
        res.on('data', (c: Buffer) => (body += c.toString()));
        res.on('end', () => resolve(body));
      }).end();
    });
    const { headers } = JSON.parse(answer) as { headers: IncomingHttpHeaders };
    expect(headers['x-forwarded-proto']).toBeUndefined();
    expect(headers['x-forwarded-host']).toBeUndefined();
    expect(headers['x-forwarded-for']).toBeUndefined();
    expect(headers[HTTP2_HEADER]).toBe('1');
  });
});

describe('the response over HTTP/2 (§4.3)', () => {
  it('without the connection headers HTTP/2 refuses, and the body whole', async () => {
    const app = await listening(
      createServer((_req, res) => {
        res.writeHead(200, { connection: 'keep-alive', 'keep-alive': 'timeout=5', 'proxy-connection': 'keep-alive', upgrade: 'h2c', 'x-kept': 'yes' });
        res.write('chunk 1, ');
        res.end('chunk 2');
      }),
    );
    const front = await secureProxy([{ base: '/', port: app }]);
    const answer = await ask2(front, '/');
    expect(answer.status).toBe(200);
    expect(answer.body).toBe('chunk 1, chunk 2');
    expect(answer.headers['x-kept']).toBe('yes');
    for (const name of ['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade']) expect(answer.headers[name]).toBeUndefined();
  });

  it('over HTTP/1.1 they are kept, as they were', async () => {
    const app = await listening(
      createServer((_req, res) => {
        res.writeHead(200, { 'keep-alive': 'timeout=5' });
        res.end('ok');
      }),
    );
    const front = await secureProxy([{ base: '/', port: app }]);
    expect((await ask1(front, '/')).headers['keep-alive']).toBe('timeout=5');
  });
});

describe('the 103 of the app (§3.6, §4.3; criterion 10)', () => {
  const hinting = () =>
    listening(
      createServer((_req, res) => {
        res.writeEarlyHints({ link: ['</a.js>; rel=modulepreload', '</b.css>; rel=preload; as=style'] });
        setTimeout(() => {
          res.writeHead(200, { 'content-type': 'text/html' });
          res.end('<!doctype html>');
        }, 20);
      }),
    );

  it('criterion 10: an HTTP/2 navigation gets the 103 before the 200, each link apart', async () => {
    const front = await secureProxy([{ base: '/', port: await hinting() }]);
    const answer = await ask2(front, '/', { 'sec-fetch-mode': 'navigate' });
    expect(answer.informational.map((h) => h[':status'])).toEqual([103]);
    const link = answer.informational[0]!.link;
    expect([link].flat().join(', ')).toBe('</a.js>; rel=modulepreload, </b.css>; rel=preload; as=style');
    expect(answer.status).toBe(200);
    expect(answer.body).toBe('<!doctype html>');
  });

  it('a client over HTTP/1.1 gets no 103, only the answer', async () => {
    const front = await secureProxy([{ base: '/', port: await hinting() }]);
    const answer = await ask1(front, '/');
    expect(answer.informational).toEqual([]);
    expect(answer.status).toBe(200);
  });

  it('another 1xx of the app is not passed on', async () => {
    const app = await listening(
      createServer((_req, res) => {
        res.writeProcessing();
        res.end('ok');
      }),
    );
    const front = await secureProxy([{ base: '/', port: app }]);
    const answer = await ask2(front, '/');
    expect(answer.informational).toEqual([]);
    expect(answer.body).toBe('ok');
  });
});

describe('the browser cancels over HTTP/2 (§4.3, CLI-28)', () => {
  it('the app is told, so its ctx.signal aborts', async () => {
    let told: (cancelled: boolean) => void = () => undefined;
    const outcome = new Promise<boolean>((resolve) => (told = resolve));
    const slow = createServer((_req, res) => {
      const timer = setTimeout(() => res.end('done'), 2000);
      res.on('close', () => {
        clearTimeout(timer);
        told(!res.writableFinished);
      });
    });
    const front = await secureProxy([{ base: '/', port: await listening(slow) }]);
    const stream = h2(front).request({ ':path': '/search?q=t' });
    stream.on('error', () => undefined);
    stream.end();
    setTimeout(() => stream.close(constants.NGHTTP2_CANCEL), 150);
    expect(await outcome).toBe(true);
  });
});

describe('fudic dev --https: Vite’s WebSocket over HTTP/1.1 and TLS (§4.4; criterion 13)', () => {
  it('the upgrade reaches its app and pipes both ways', async () => {
    const heads: string[] = [];
    const app = createNetServer((socket) => {
      socket.once('data', (head) => {
        heads.push(head.toString());
        socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
        socket.on('data', (data) => socket.write(data));
      });
    });
    const front = await secureProxy([{ base: '/', port: await listening(app as unknown as Server) }]);
    const socket: TLSSocket = await new Promise((resolve, reject) => {
      const s = tlsConnect({ host: '127.0.0.1', port: front, servername: 'localhost', ca: TLS.cert, ALPNProtocols: ['http/1.1'] }, () => resolve(s));
      s.on('error', reject);
    });
    sockets.add(socket);
    const read = (until: string) =>
      new Promise<string>((resolve) => {
        let text = '';
        const onData = (d: Buffer) => {
          text += d.toString();
          if (text.includes(until)) {
            socket.off('data', onData);
            resolve(text);
          }
        };
        socket.on('data', onData);
      });
    socket.write('GET /?token=hmr HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    expect(await read('\r\n\r\n')).toContain('101 Switching Protocols');
    socket.write('ping');
    expect(await read('ping')).toBe('ping');
    expect(heads[0]).toMatch(/^GET \/\?token=hmr HTTP\/1\.1\r\n/u);
  });
});

describe('the headers, one by one', () => {
  const req = (headers: IncomingHttpHeaders, major = 2, socket: { remoteAddress?: string } = { remoteAddress: "10.0.0.1" }) =>
    ({ headers, httpVersionMajor: major, socket }) as unknown as IncomingMessage;

  it('upstreamHeaders without --https: the very same object', () => {
    const headers = { host: 'a', [HTTP2_HEADER]: '1' };
    expect(upstreamHeaders(req(headers), false)).toBe(headers);
  });

  it('upstreamHeaders: :authority wins over host; HTTP/1.1 keeps its host', () => {
    expect(upstreamHeaders(req({ ':authority': 'localhost:4173', ':path': '/', host: 'other' }), true)).toEqual({
      host: 'localhost:4173',
      'x-forwarded-host': 'localhost:4173',
      'x-forwarded-proto': 'https',
      'x-forwarded-for': '10.0.0.1',
      [HTTP2_HEADER]: '1',
    });
    expect(upstreamHeaders(req({ host: 'localhost:4173' }, 1), true)).toEqual({
      host: 'localhost:4173',
      'x-forwarded-host': 'localhost:4173',
      'x-forwarded-proto': 'https',
      'x-forwarded-for': '10.0.0.1',
    });
  });

  it('upstreamHeaders: no host and no client address, nothing made up', () => {
    expect(upstreamHeaders(req({}, 1, {}), true)).toEqual({ 'x-forwarded-proto': 'https' });
  });

  it('downstreamHeaders: the same object for HTTP/1.1; without the connection headers for HTTP/2', () => {
    const headers = { connection: 'close', 'transfer-encoding': 'chunked', 'content-type': 'text/html' };
    expect(downstreamHeaders(headers, false)).toBe(headers);
    expect(downstreamHeaders(headers, true)).toEqual({ 'content-type': 'text/html' });
  });

  it('earlyHints: one Link line split into its links, commas inside a link kept, other headers as they are', () => {
    expect(
      earlyHints({
        link: '</a.js>; rel=modulepreload, </f.woff2>; rel=preload; as=font; crossorigin, </b.css>; rel=preload; as=style',
        'x-other': 'v',
        connection: 'keep-alive',
      }),
    ).toEqual({
      link: ['</a.js>; rel=modulepreload', '</f.woff2>; rel=preload; as=font; crossorigin', '</b.css>; rel=preload; as=style'],
      'x-other': 'v',
    });
    expect(earlyHints({ link: ['</a.js>; rel=preload', '</b.js>; rel=preload, </c.js>; rel=preload'] as unknown as string }).link).toEqual([
      '</a.js>; rel=preload',
      '</b.js>; rel=preload',
      '</c.js>; rel=preload',
    ]);
  });
});
