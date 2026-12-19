// Renders every page of the website's apps from their built `edge/` modules and records, per
// page, the time to the first byte of the body (the first byte after `</head>`), the time to the
// last byte, the bytes and the chunks. Warm: each page renders a few times before it is measured.
//
//   node scripts/measure-render.mjs [out.json] [--runs N] [--warm N] [--app site,mcp,tutorials]
//     [--param name=value,...] [--html dir]
//
// Run it after `pnpm build` of the web, before and after a change, and compare the two files.

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const ROOT = resolve(import.meta.dirname, '..');
const APPS = ['site', 'mcp', 'tutorials'];

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at === -1 ? fallback : args.splice(at, 2)[1];
};
const runs = Number(option('--runs', '30'));
const warm = Number(option('--warm', '5'));
const apps = option('--app', APPS.join(',')).split(',');
// A page painted on each request has no path in the deploy: its parameters come from here.
const fill = Object.fromEntries(option('--param', 'code=FUD0820').split(',').map((kv) => kv.split('=')));
// Where the HTML of every page is written, one file per page, to compare two builds.
const htmlDir = option('--html', undefined);
const out = args[0];

const HEAD_END = new TextEncoder().encode('</head>');

/** Where `</head>` ends in the bytes read so far, or -1. */
function headEnd(bytes) {
  outer: for (let i = 0; i + HEAD_END.length <= bytes.length; i++) {
    for (let j = 0; j < HEAD_END.length; j++) if (bytes[i + j] !== HEAD_END[j]) continue outer;
    return i + HEAD_END.length;
  }
  return -1;
}

/** One render, timed. */
async function renderOnce(mod, ctx) {
  const t0 = performance.now();
  const reader = mod.render(ctx).getReader();
  let first;
  let body;
  let size = 0;
  let chunks = 0;
  let head = new Uint8Array(0);
  let headDone = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const now = performance.now();
    first ??= now - t0;
    chunks++;
    size += value.length;
    if (!headDone) {
      const joined = new Uint8Array(head.length + value.length);
      joined.set(head);
      joined.set(value, head.length);
      const end = headEnd(joined);
      if (end === -1) head = joined;
      else {
        headDone = true;
        if (end < joined.length) body = now - t0;
      }
    } else body ??= now - t0;
  }
  const total = performance.now() - t0;
  return { first, body: body ?? total, total, size, chunks };
}

/** The HTML of one render, untimed, for `--html`. */
const renderText = (mod, ctx) => new Response(mod.render(ctx)).text();

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** The module of a route: its pattern with `/` as `-`, and `index` for the home. */
const moduleOf = (pattern) => (pattern === '/' ? 'index' : pattern.slice(1).replaceAll('/', '-').replaceAll(':', ''));

/** The concrete paths of a pattern: itself, or for a parameter the pages the deploy lists. */
function matcher(pattern) {
  const source = pattern.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&').replace(/:([A-Za-z0-9_]+)/gu, '(?<$1>[^/]+)');
  return new RegExp(`^${source}$`, 'u');
}

const report = {};
for (const app of apps) {
  const dir = join(ROOT, 'web/apps', app);
  const edge = join(dir, '.fudic/edge');
  const routes = JSON.parse(await readFile(join(dir, 'dist/fudic-routes.json'), 'utf8')).routes;
  const deploy = JSON.parse(await readFile(join(edge, 'deploy.json'), 'utf8'));
  const paths = deploy.pages.map((p) => p.path);
  const files = new Set(await readdir(edge));
  report[app] = {};
  for (const route of routes) {
    const name = moduleOf(route.pattern);
    if (!files.has(`${name}.js`)) {
      report[app][route.pattern] = { error: `no module ${name}.js` };
      continue;
    }
    const re = matcher(route.pattern);
    const listed = paths.filter((p) => re.test(p)).slice(0, 1);
    const filled = route.pattern.replace(/:([A-Za-z0-9_]+)/gu, (_, name) => fill[name] ?? `:${name}`);
    const concrete = !route.pattern.includes(':') ? [route.pattern] : listed.length > 0 ? listed : filled.includes(':') ? [] : [filled];
    if (concrete.length === 0) {
      report[app][route.pattern] = { error: 'no concrete path' };
      continue;
    }
    const path = concrete[0];
    const mod = await import(pathToFileURL(join(edge, `${name}.js`)).href);
    const ctx = () => ({
      origin: 'ssg',
      url: new URL(path, 'http://localhost'),
      params: re.exec(path)?.groups ?? {},
      mode: route.mode,
      nonce: '',
      response: { status: 200, headers: new Headers() },
    });
    try {
      for (let i = 0; i < warm; i++) await renderOnce(mod, ctx());
      const samples = [];
      for (let i = 0; i < runs; i++) samples.push(await renderOnce(mod, ctx()));
      const last = samples.at(-1);
      if (htmlDir !== undefined) {
        const file = join(htmlDir, app, `${path === '/' ? 'index' : path.slice(1)}.html`);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, await renderText(mod, ctx()));
      }
      report[app][path] = {
        firstMs: +median(samples.map((s) => s.first)).toFixed(3),
        bodyMs: +median(samples.map((s) => s.body)).toFixed(3),
        totalMs: +median(samples.map((s) => s.total)).toFixed(3),
        bytes: last.size,
        chunks: last.chunks,
      };
    } catch (err) {
      report[app][path] = { error: String(err?.message ?? err) };
    }
  }
}

const text = JSON.stringify(report, null, 1);
if (out !== undefined) await writeFile(out, text);
else process.stdout.write(text + '\n');
