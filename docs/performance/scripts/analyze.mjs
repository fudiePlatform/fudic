// Summarizes a .cpuprofile: self time by function and by file, plus inclusive time by function.
import { readFileSync } from 'node:fs';
const p = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const parent = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const self = new Map();
const dts = p.timeDeltas;
p.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (dts[i] ?? 0)));
const total = [...self.values()].reduce((a, b) => a + b, 0);
const short = (u) => u.replace(/.*node_modules[\\/]\.pnpm[\\/]/, 'pnpm:').replace(/.*?[\\/](?=(packages|web|examples)[\\/])/, '');
const key = (n) => `${n.callFrame.functionName || '(anon)'} ${short(n.callFrame.url)}:${n.callFrame.lineNumber + 1}`;
const selfFn = new Map(), selfFile = new Map(), incl = new Map();
for (const [id, t] of self) {
  const n = byId.get(id);
  selfFn.set(key(n), (selfFn.get(key(n)) ?? 0) + t);
  const f = short(n.callFrame.url) || n.callFrame.functionName;
  selfFile.set(f, (selfFile.get(f) ?? 0) + t);
  const seen = new Set();
  for (let cur = id; cur !== undefined; cur = parent.get(cur)) {
    const k = key(byId.get(cur));
    if (seen.has(k)) continue;
    seen.add(k);
    incl.set(k, (incl.get(k) ?? 0) + t);
  }
}
const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / 1000).toFixed(0).padStart(7)} ms  ${k}`).join('\n');
console.log(`total ${(total / 1000).toFixed(0)} ms\n--- self by file\n${top(selfFile, 15)}\n--- self by fn\n${top(selfFn, 25)}\n--- inclusive by fn\n${top(incl, 60)}`);
