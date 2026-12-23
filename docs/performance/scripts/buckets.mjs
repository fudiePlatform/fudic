// Self time of a .cpuprofile by owner: fudic's compiler, fudic's vite plugin, other fudic
// packages, Vite, rolldown/oxc, node's fs/modules, GC, the profiler itself, the rest.
import { readFileSync } from 'node:fs';
for (const file of process.argv.slice(2)) {
  const p = JSON.parse(readFileSync(file, 'utf8'));
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const bucket = (id) => {
    const n = byId.get(id);
    const u = n.callFrame.url.replace(/\\/g, '/');
    const f = n.callFrame.functionName;
    // The profiler's own cost, wherever it sits.
    for (let cur = id; cur !== undefined; cur = parent.get(cur)) {
      if (byId.get(cur).callFrame.url.startsWith('node:inspector')) return 'profiler';
    }
    if (f === '(garbage collector)') return 'gc';
    if (f === '(idle)' || f === '(program)') return 'idle/program';
    if (/packages\/compiler\//.test(u)) return 'fudic compiler';
    if (/packages\/vite\//.test(u)) return 'fudic vite plugin';
    if (/packages\/[^/]+\//.test(u) && !/node_modules/.test(u)) return 'fudic other';
    if (/\/vite@/.test(u)) return 'vite';
    if (/rolldown|oxc-parser|oxc/.test(u)) return 'rolldown/oxc';
    if (u === '' ) {
      // Natives: attribute to the nearest owner with a URL.
      for (let cur = parent.get(id); cur !== undefined; cur = parent.get(cur)) {
        const pu = byId.get(cur).callFrame.url.replace(/\\/g, '/');
        if (pu === '') continue;
        if (/packages\/compiler\//.test(pu)) return 'fudic compiler (native: fs, regex…)';
        if (/packages\/vite\//.test(pu)) return 'fudic vite plugin (native)';
        if (/\/vite@/.test(pu)) return 'vite (native)';
        if (pu.startsWith('node:')) continue;
        return 'other (native)';
      }
      return 'native, no owner';
    }
    if (u.startsWith('node:')) return 'node internals';
    return 'other';
  };
  const self = new Map();
  p.samples.forEach((id, i) => {
    const b = bucket(id);
    self.set(b, (self.get(b) ?? 0) + (p.timeDeltas[i] ?? 0));
  });
  const total = [...self.values()].reduce((a, b) => a + b, 0);
  console.log(`== ${file}: ${(total / 1000).toFixed(0)} ms`);
  for (const [k, v] of [...self].sort((a, b) => b[1] - a[1])) console.log(`${(v / 1000).toFixed(0).padStart(6)} ms  ${k}`);
}
