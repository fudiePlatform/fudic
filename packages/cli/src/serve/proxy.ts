/**
 * The one port of `fudic dev` and `fudic preview` (BUG-50 §4.5): a reverse proxy in front of one
 * Vite per app, as a gateway or a monolith would put them on one origin.
 *
 * A request goes to the app with the longest base it starts with, `/admin/x` to `admin` before
 * `/` gets it. `/_fudic/…` is the exception: the runtime belongs to the ORIGIN, not to an app
 * (SDD-45 §4.2), so it is asked of each app in turn until one has it. A WebSocket upgrade — Vite's
 * HMR — is piped to its app untouched.
 *
 * With `tls` (`--https`, SDD-90 §4.3) it listens in HTTPS and HTTP/2, with HTTP/1.1 for whoever
 * does not speak HTTP/2, and the apps behind, still in plain HTTP, are told what the browser
 * used: `X-Forwarded-Proto`, `-Host`, `-For`, and `X-Fudic-Http2` (SDD-90 §3.5).
 */

import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createSecureServer, type Http2SecureServer, type Http2ServerRequest, type Http2ServerResponse } from 'node:http2';
import { connect } from 'node:net';
import type { Duplex } from 'node:stream';
import { appFor } from '../workspace/bases.js';

/** An app behind the proxy: its base URL, and the port its own server listens on. */
export interface Backend {
  readonly base: string;
  readonly port: number;
}

/** The certificate and key the proxy serves HTTPS with, in PEM. */
export interface ProxyTls {
  readonly key: string;
  readonly cert: string;
}

/** The proxy: plain HTTP/1.1, or HTTPS and HTTP/2 with `tls`. */
export type ProxyServer = Server | Http2SecureServer;

/**
 * A request and a response as the handler sees them. HTTP/2's compatibility API
 * (`Http2ServerRequest`, `Http2ServerResponse`) mirrors `node:http`'s in everything the proxy
 * uses — `url`, `headers`, `httpVersionMajor`, `socket`, `writeHead`, `writeEarlyHints`, `pipe` —
 * which is what keeps the proxy's logic one (SDD-90 §4.3).
 */
type ProxyRequest = IncomingMessage;
type ProxyResponse = ServerResponse;
type Http2Handler = (req: Http2ServerRequest, res: Http2ServerResponse) => void;

/** Where the runtime is published, at the root of the origin whatever the app. */
const RUNTIME = '/_fudic/';

const HOST = '127.0.0.1';

/** What HTTP/2 does not allow in a response: the headers of a connection (RFC 9113 §8.2.2). */
const CONNECTION_HEADERS = ['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade'];

/** The signal that the browser speaks HTTP/2; only an app with `trustProxy` reads it (SDD-90 §8.1). */
export const HTTP2_HEADER = 'x-fudic-http2';

export function createProxy(backends: readonly Backend[]): Server;
export function createProxy(backends: readonly Backend[], tls: ProxyTls | undefined): ProxyServer;
export function createProxy(backends: readonly Backend[], tls?: ProxyTls): ProxyServer {
  const ordered = [...backends].sort((a, b) => b.base.length - a.base.length);
  const secure = tls !== undefined;
  const handle = (req: ProxyRequest, res: ProxyResponse): void => {
    const path = pathOf(req);
    // `/admin` is the app at `/admin/`: sent there, as Vite does for its own base.
    const bare = ordered.find((backend) => backend.base !== '/' && path === backend.base.slice(0, -1));
    if (bare !== undefined) {
      res.writeHead(301, { location: `${bare.base}${urlOf(req).slice(path.length)}` });
      res.end();
      return;
    }
    const candidates = path.startsWith(RUNTIME) ? ordered : [appFor(ordered, path)].filter((b) => b !== undefined);
    forward(req, res, candidates.map((backend) => backend.port), secure);
  };
  const server: ProxyServer = secure
    ? createSecureServer({ key: tls.key, cert: tls.cert, allowHTTP1: true }, handle as unknown as Http2Handler)
    : createServer(handle);
  // Vite's HMR: a WebSocket, which comes over HTTP/1.1 also with `tls` (`allowHTTP1`, SDD-90 §4.4).
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const backend = appFor(ordered, pathOf(req));
    if (backend === undefined) {
      socket.destroy();
      return;
    }
    tunnel(req, socket, head, backend.port);
  });
  return server;
}

/**
 * The headers the app gets. Without `secure`, the browser's, as they came. With it, without the
 * HTTP/2 pseudo-headers (`:authority` becomes `host`), and with what the proxy knows: the
 * protocol, the host and the client, and whether the browser speaks HTTP/2 (SDD-90 §3.5).
 */
export function upstreamHeaders(req: ProxyRequest, secure: boolean): IncomingHttpHeaders {
  if (!secure) return req.headers;
  const headers: IncomingHttpHeaders = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (!name.startsWith(':') && name !== HTTP2_HEADER) headers[name] = value;
  }
  const host = (req.headers[':authority'] as string | undefined) ?? req.headers.host;
  if (host !== undefined) {
    headers.host = host;
    headers['x-forwarded-host'] = host;
  }
  headers['x-forwarded-proto'] = 'https';
  const client = req.socket.remoteAddress;
  const before = req.headers['x-forwarded-for'];
  if (client !== undefined) headers['x-forwarded-for'] = before === undefined ? client : `${String(before)}, ${client}`;
  if (req.httpVersionMajor >= 2) headers[HTTP2_HEADER] = '1';
  return headers;
}

/**
 * The headers of the app's `103`, as `writeEarlyHints` takes them: `Link` arrives as one line
 * with every link joined by commas, and Node wants each link apart.
 */
export function earlyHints(headers: IncomingHttpHeaders): Record<string, string | string[]> {
  const hints: Record<string, string | string[]> = {};
  for (const [name, value] of Object.entries(downstreamHeaders(headers, true))) {
    if (name === 'link') hints[name] = [value as string | string[]].flat().flatMap((line) => line.split(/,\s*(?=<)/u));
    else hints[name] = value as string | string[];
  }
  return hints;
}

/** The app's response headers, without what HTTP/2 refuses when the browser speaks it. */
export function downstreamHeaders(headers: IncomingHttpHeaders, http2: boolean): IncomingHttpHeaders {
  if (!http2) return headers;
  const kept: IncomingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!CONNECTION_HEADERS.includes(name)) kept[name] = value;
  }
  return kept;
}

/** A request of a server always has its url: `undefined` is only the client side's. */
function urlOf(req: ProxyRequest): string {
  return req.url as string;
}

function pathOf(req: ProxyRequest): string {
  return new URL(urlOf(req), 'http://localhost').pathname;
}

/**
 * Hand the request to the first port, or to the next one when it answers 404 and there is a
 * next one. Only a runtime request has several, and it is a GET: there is no body to replay.
 */
function forward(req: ProxyRequest, res: ProxyResponse, ports: readonly number[], secure: boolean): void {
  const [port, ...rest] = ports;
  if (port === undefined) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`404 ${urlOf(req)}: no app is served here`);
    return;
  }
  const http2 = req.httpVersionMajor >= 2;
  const upstream = request({ host: HOST, port, path: urlOf(req), method: req.method, headers: upstreamHeaders(req, secure) }, (answer) => {
    if (answer.statusCode === 404 && rest.length > 0) {
      answer.resume();
      forward(req, res, rest, secure);
      return;
    }
    res.writeHead(answer.statusCode as number, downstreamHeaders(answer.headers, http2));
    // The app died halfway through the body: the browser gets a broken response, not a hang.
    answer.on('error', () => res.destroy());
    answer.pipe(res);
  });
  // The app's `103 Early Hints`, passed on before its response: only to a browser over HTTP/2,
  // the one the app sends it for (SDD-90 §3.6).
  if (http2) {
    upstream.on('information', (info) => {
      if (info.statusCode === 103) res.writeEarlyHints(earlyHints(info.headers));
    });
  }
  upstream.on('error', () => {
    // Cut below by the browser that left, or by the app once it had begun to answer: there is
    // no one to tell, or no status left to change.
    if (res.headersSent || res.destroyed) {
      res.destroy();
      return;
    }
    res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('502 the app did not answer');
  });
  // The browser cancelled — a search superseded by the next key —: the app is told so, as it is
  // in production, and its `ctx.signal` aborts instead of the handler running to the end.
  // Over HTTP/2 a stream the browser reset still closes with `writableFinished` set, so the end
  // is tracked here, and the reset itself (`aborted`) cuts too.
  let finished = false;
  res.on('finish', () => (finished = true));
  res.on('close', () => {
    if (!finished) upstream.destroy();
  });
  req.on('aborted', () => upstream.destroy());
  if (rest.length > 0) upstream.end();
  else req.pipe(upstream);
}

/** A WebSocket upgrade, written to the app as it came and then piped both ways. */
function tunnel(req: IncomingMessage, socket: Duplex, head: Buffer, port: number): void {
  const upstream = connect(port, HOST, () => {
    const headers: string[] = [];
    for (let i = 0; i < req.rawHeaders.length; i += 2) headers.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    upstream.write(`${req.method} ${req.url} HTTP/${req.httpVersion}\r\n${headers.join('\r\n')}\r\n\r\n`);
    upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
}
