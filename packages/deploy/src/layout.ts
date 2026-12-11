/**
 * The files of a unit, where a host serves them (SDD-92 §4.2): each app's `dist` under its `base`,
 * and the runtime — `/_fudic/…`, the origin's and not an app's — fused at the root, from every app
 * the unit carries the runtime of. Each with what it is (`FileKind`).
 */

import { existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { BuiltApp, DeployUnit, FileKind, LaidFile } from './types.js';

/** Every file under `dir`, as `a/b.js`. */
function filesUnder(dir: string): readonly string[] {
  if (!existsSync(dir)) return [];
  return (readdirSync(dir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).replace(/\\/gu, '/'))
    .sort();
}

/** `about/index.html` → `/about`; `index.html` → `/`: the page a file is, without `base`. */
const pageOf = (file: string): string => `/${file.replace(/(?:^|\/)index\.html$/u, '')}`;

/** What `file` (relative to `app.dist`, outside the runtime) is. */
function kindOf(app: BuiltApp, file: string): FileKind {
  const path = `/${file}`;
  if (path === app.ownFiles.manifest || path === app.ownFiles.worker) return 'own';
  const page = file.endsWith('.html') ? app.pages.find((p) => p.path === pageOf(file)) : undefined;
  if (page !== undefined) return page.static ? 'page' : 'dynamic-page';
  // Vite's `assets/` carries a hash in every name.
  return file.startsWith('assets/') ? 'immutable' : 'other';
}

/** The files of `unit`, sorted by path. A runtime file two apps carry is laid once. */
export function assetLayout(unit: DeployUnit): readonly LaidFile[] {
  const byPath = new Map<string, LaidFile>();
  for (const app of unit.runtime) {
    const runtime = app.runtimePrefix.slice(1);
    for (const file of filesUnder(join(app.dist, runtime))) {
      const path = `${app.runtimePrefix}${file}`;
      if (!byPath.has(path)) byPath.set(path, { from: join(app.dist, runtime, file), path, kind: 'immutable', app });
    }
  }
  for (const app of unit.apps) {
    const runtime = app.runtimePrefix.slice(1);
    for (const file of filesUnder(app.dist)) {
      if (file.startsWith(runtime)) continue;
      const kind = kindOf(app, file);
      const path = `${app.base}${file}`;
      const page = kind === 'page' || kind === 'dynamic-page' ? `${app.base}${pageOf(file).slice(1)}` : undefined;
      byPath.set(path, { from: join(app.dist, file), path, kind, app, ...(page === undefined ? {} : { page }) });
    }
  }
  return [...byPath.values()].sort((a, b) => (a.path < b.path ? -1 : 1));
}
