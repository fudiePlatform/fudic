// Top-down call tree of a .cpuprofile under every frame whose name matches argv[3], merged by
// path; children under argv[4] ms (default 8) are dropped; depth limited by argv[5] (default 14).
import { readFileSync } from 'node:fs';
const p = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const match = new RegExp(process.argv[3]);
const min = Number(process.argv[4] ?? 8) * 1000;
const maxDepth = Number(process.argv[5] ?? 14);
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const self = new Map();
p.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (p.timeDeltas[i] ?? 0)));
const short = (u) => u.replace(/.*node_modules[\\/]\.pnpm[\\/]/, 'pnpm:').replace(/.*?[\\/]packages[\\/]/, '').replace(/[\\/]dist[\\/]/, '/');
const key = (n) => `${n.callFrame.functionName || '(anon)'} ${short(n.callFrame.url)}:${n.callFrame.lineNumber + 1}`;
const totalOf = new Map();
const total = (id) => {
  if (totalOf.has(id)) return totalOf.get(id);
  const n = byId.get(id);
  const t = (self.get(id) ?? 0) + (n.children ?? []).reduce((a, c) => a + total(c), 0);
  totalOf.set(id, t);
  return t;
};
// Merge: tree of key -> { t, self, kids }
const merged = { t: 0, self: 0, kids: new Map() };
const add = (into, id, depth) => {
  const n = byId.get(id);
  const k = key(n);
  let slot = into.kids.get(k);
  if (!slot) into.kids.set(k, (slot = { t: 0, self: 0, kids: new Map() }));
  slot.t += total(id);
  slot.self += self.get(id) ?? 0;
  if (depth < maxDepth) for (const c of n.children ?? []) add(slot, c, depth + 1);
};
const roots = [];
const find = (id, inside) => {
  const n = byId.get(id);
  const hit = !inside && match.test(key(n));
  if (hit) roots.push(id);
  for (const c of n.children ?? []) find(c, inside || hit);
};
find(p.nodes[0].id, false);
for (const r of roots) add(merged, r, 0);
const print = (node, indent) => {
  for (const [k, v] of [...node.kids].sort((a, b) => b[1].t - a[1].t)) {
    if (v.t < min) continue;
    console.log(`${(v.t / 1000).toFixed(0).padStart(6)} ms ${(v.self / 1000).toFixed(0).padStart(4)} self  ${'  '.repeat(indent)}${k}`);
    print(v, indent + 1);
  }
};
print(merged, 0);
