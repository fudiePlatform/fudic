// node start.mjs: serves the release `current` names, with the secret of this folder.
import { readFileSync } from 'node:fs';

const here = new URL('.', import.meta.url);
process.env.FUDIC_SECRET ??= readFileSync(new URL('secret', here), 'utf8').trim();
const current = readFileSync(new URL('current', here), 'utf8').trim();
console.log(`release ${current}`);
await import(new URL(`releases/${current}/serve.mjs`, here).href);
