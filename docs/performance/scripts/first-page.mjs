// Starts an app's Vite in-process, lets dev's start settle, then profiles the FIRST visit to
// each page given and times a second visit. One .cpuprofile per page.
import { Session } from 'node:inspector/promises';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const [root, outPrefix, ...pages] = process.argv.slice(2);
const req = createRequire(root + '/package.json');
const { createServer } = await import(pathToFileURL(req.resolve('vite')).href);

const t0 = performance.now();
// A spy, first in line: which ids Vite loads and transforms during each visit. It returns
// nothing, so every real hook runs as ever.
let seen = null;
const spy = {
  name: 'spy',
  enforce: 'pre',
  transform(code, id) {
    seen?.push(`${String(code.length).padStart(8)} ${id}`);
    return null;
  },
};
const server = await createServer({ root, server: { port: 5199, strictPort: true }, logLevel: 'warn', plugins: [spy] });
await server.listen();
console.log(`listen ${(performance.now() - t0).toFixed(0)} ms`);

const get = async (u) => {
  const s = performance.now();
  const r = await fetch('http://localhost:5199' + u, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(60000) });
  await r.text();
  return { status: r.status, ms: performance.now() - s };
};
// Dev's start: the home warm, the background graphs, the typecheck's first pass (another process).
await new Promise((r) => setTimeout(r, Number(process.env.SETTLE ?? 25000)));

const session = new Session();
session.connect();
await session.post('Profiler.enable');
await session.post('Profiler.setSamplingInterval', { interval: 200 });
for (const [i, page] of pages.entries()) {
  seen = [];
  await session.post('Profiler.start');
  const first = await get(page);
  const { profile } = await session.post('Profiler.stop');
  writeFileSync(`${outPrefix}-${i}.cpuprofile`, JSON.stringify(profile));
  writeFileSync(`${outPrefix}-${i}.loads.txt`, seen.join('\n'));
  seen = [];
  await session.post('Profiler.start');
  const second = await get(page);
  const { profile: again } = await session.post('Profiler.stop');
  writeFileSync(`${outPrefix}-${i}b.cpuprofile`, JSON.stringify(again));
  writeFileSync(`${outPrefix}-${i}b.loads.txt`, seen.join('\n'));
  console.log(`${page} first ${first.status} ${first.ms.toFixed(0)} ms, second ${second.status} ${second.ms.toFixed(0)} ms`);
}
await server.close();
process.exit(0);
