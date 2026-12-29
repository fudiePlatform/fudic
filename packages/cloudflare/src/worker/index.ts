/**
 * `@fudic/cloudflare/worker` (SDD-92 §4.5): what runs in the Worker of a group. Cloudflare serves
 * every file of the group itself and calls the Worker for the rest; here each request goes to the
 * app whose `base` is the longest that starts its path, and that app's server answers it — or its
 * `404`.
 *
 * The servers, and the modules of every route they paint, are made when the Worker starts and not
 * on its first request: Cloudflare counts the start apart from the CPU of a request.
 */

import { createServer, type FudicServer, type ServerApp, type ServerOptions } from '@fudic/server';
import { r2Spool, type R2BucketLike } from './r2-spool.js';
import { keptFile, type KvNamespaceLike } from './kept-files.js';
import { workerWarning } from './warning.js';

export type { KvNamespaceLike } from './kept-files.js';
export { r2Spool, PART_SIZE, type R2BucketLike } from './r2-spool.js';
export { workerWarning } from './warning.js';

/** What `ASSETS` is: Cloudflare's own files of the Worker. */
export interface AssetsLike {
  fetch(request: Request): Promise<Response>;
}

/** The bindings fudic reads. */
export interface WorkerEnv {
  readonly ASSETS?: AssetsLike;
  readonly FUDIC_UPLOADS?: R2BucketLike;
  readonly FUDIC_FILES?: KvNamespaceLike;
  readonly [binding: string]: unknown;
}

/** An app of the group: its `.fudic/edge/server.mjs`, and what `deploy.json` says of it. */
export interface AppModule {
  readonly createApp: (io: { prerendered(pathname: string): Promise<string | null> }) => ServerApp;
  /** `fudic.json`'s `serve`: what its server is told. */
  readonly config: Pick<ServerOptions, 'trustProxy' | 'uploads'>;
  /** Vite's `base`, with its trailing slash. */
  readonly base: string;
  /** Whether a function of it receives files: they wait in R2. */
  readonly uploads?: boolean;
}

/** The Worker's handler, and the promise of its start: every route module loaded. */
export interface FudicWorker {
  fetch(request: Request): Promise<Response>;
  /** Settles once every module the servers paint with is loaded. `worker.mjs` awaits it at its top. */
  readonly ready: Promise<void>;
}

/** The host the prerendered pages are asked to `ASSETS` with: it reads only the path. */
const ASSETS_ORIGIN = 'https://assets.invalid';

/** `process.env` with `nodejs_compat`: Wrangler's `vars` and secrets, as in Node. */
function processEnv(name: string): string | undefined {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name];
}

/** A server of the group, with the app it serves. */
interface Mounted {
  readonly base: string;
  readonly app: ServerApp;
  readonly server: FudicServer;
}

/**
 * The server code behind a promise of `ready`, loaded. Its failure is not the start's: the Worker
 * starts, and the requests that need that code answer with its error, as they would anyway.
 */
const settled = (ready: Promise<unknown> | undefined): Promise<unknown> => (ready ?? Promise.resolve()).catch(() => undefined);

/**
 * Every module `app` paints with — its routes', and its error page's in each locale — and the
 * server code their `load` and the app's functions run: otherwise the first request that needs it
 * would load it, and pay for it.
 */
async function loadAll(app: ServerApp): Promise<void> {
  const routes = app.routes().filter((route) => route.renders);
  const errorPage = async (locale: string | undefined): Promise<unknown> => settled((await app.errorPage(locale))?.module.ready);
  await Promise.all([
    ...routes.map(async (route) => settled((await app.module(route.pattern)).ready)),
    errorPage(undefined),
    ...app.locales.map(errorPage),
    settled(app.ready),
  ]);
}

/**
 * The Worker of `apps`, with the bindings of `env` — `import { env } from 'cloudflare:workers'`, the
 * same object every request is given.
 */
export function createWorker(apps: readonly AppModule[], env: WorkerEnv): FudicWorker {
  const secret = processEnv('FUDIC_SECRET');
  // `fudic preview` serves over http, as on Node: its cookies go out without `Secure`.
  const insecure = processEnv('FUDIC_SECURE_COOKIES') === 'false';
  const mounted: Mounted[] = apps.map((mod) => {
    const app = mod.createApp({
      // A page that kept its nonce token is a file the Worker reads and fills: `run_worker_first`.
      prerendered: async (pathname) => {
        if (env.ASSETS === undefined) return null;
        const response = await env.ASSETS.fetch(new Request(`${ASSETS_ORIGIN}${mod.base}${pathname.slice(1)}`));
        return response.ok ? response.text() : null;
      },
    });
    const bucket = env.FUDIC_UPLOADS;
    const server = createServer(app, {
      ...mod.config,
      ...(secret !== undefined ? { secret } : {}),
      ...(insecure ? { secureCookies: false } : {}),
      ...(mod.uploads === true && bucket !== undefined ? { spool: () => r2Spool(bucket) } : {}),
      onWarning: workerWarning,
    });
    return { base: mod.base, app, server };
  });
  const byBase = [...mounted].sort((a, b) => b.base.length - a.base.length);
  const appFor = (pathname: string): Mounted | undefined =>
    byBase.find((m) => pathname.startsWith(m.base) || `${pathname}/` === m.base);
  return {
    ready: Promise.all(mounted.map((m) => loadAll(m.app))).then(() => undefined),
    async fetch(request) {
      const kept = env.FUDIC_FILES === undefined ? null : await keptFile(env.FUDIC_FILES, request);
      if (kept !== null) return kept;
      const target = appFor(new URL(request.url).pathname);
      if (target !== undefined) {
        const answered = (await target.server.fetch(request)) ?? (await target.server.notFound(request));
        if (answered !== null) return answered;
      }
      return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    },
  };
}
