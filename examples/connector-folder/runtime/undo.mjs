// node undo.mjs: `current` goes back to the release before it. The releases stay; start.mjs
// serves the one `current` names from then on.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const here = new URL('.', import.meta.url);
const current = Number(readFileSync(new URL('current', here), 'utf8').trim());
const before = readdirSync(new URL('releases/', here))
  .filter((name) => /^\d+$/u.test(name))
  .map(Number)
  .filter((n) => n < current)
  .sort((a, b) => b - a)[0];
if (before === undefined) {
  console.error(`release ${current} is the first: there is none before it`);
  process.exit(1);
}
writeFileSync(new URL('current', here), `${before}\n`);
console.log(`current: release ${before} (was ${current})`);
