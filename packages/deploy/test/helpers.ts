/** What the tests of `@fudic/deploy` build apps and folders with. */

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { DeployConfig } from '@fudic/config';
import type { BuiltApp, DeployUnit } from '../src/index.js';

/** A built app with nothing in it but what `over` says. */
export function app(over: Partial<BuiltApp> = {}): BuiltApp {
  return {
    id: 'site',
    root: '/apps/site',
    base: '/',
    dist: '/apps/site/dist',
    server: '/apps/site/.fudic/edge/server.mjs',
    runtimePrefix: '/_fudic/',
    pages: [],
    pageHeaders: {},
    assetsHeaders: [],
    ownFiles: { manifest: '/fudic-routes.json' },
    uploads: false,
    maxUpload: 0,
    ...over,
  };
}

/** `deploy` of `fudic.json`, resolved. */
export const deploy = (group: string, target = 'cloudflare', options: Record<string, unknown> = {}): DeployConfig => ({ target, group, options });

/** A unit of `apps`, carrying the runtime of `runtime` (the same apps by default). */
export const unit = (apps: readonly BuiltApp[], runtime: readonly BuiltApp[] = apps, name = 'g'): DeployUnit => ({ name, apps, runtime });

/** A fresh folder of this run. */
export const tempDir = (prefix: string): string => mkdtempSync(join(tmpdir(), `fudic-deploy-${prefix}-`));

/** Writes `files` (relative path → text) under `root`. */
export function write(root: string, files: Readonly<Record<string, string>>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}
