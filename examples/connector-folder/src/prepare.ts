/**
 * A group prepared for the folder "platform":
 *
 *     .fudic/folder/<group>/   in its first app
 *     ├── public/              what is served as a file
 *     ├── pages/               the pages that kept their nonce token: only the function reads them
 *     ├── files.json           each served URL: its file and its headers
 *     ├── function.mjs         the apps' servers, for what is not a file
 *     └── serve.mjs            the platform itself: a Node server of the above
 *
 * and checked: the platform's own limit, `maxFiles`.
 */

import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetLayout, headerPlan, headersAt, type DeployIo, type DeployUnit, type LaidFile, type Prepared } from '@fudic/deploy';
import { FUD1622, type FudDiagnostic } from '@fudic/diagnostics';
import { functionModule, serverEntries } from './function-module.js';
import { optionsOf, TARGET } from './options.js';

/** What the connector ships to run the platform: `serve.mjs`, `start.mjs`, `undo.mjs`. */
export const RUNTIME = fileURLToPath(new URL('../runtime/', import.meta.url));

/** Where a group is prepared. */
export const preparedDir = (unit: DeployUnit): string => join(unit.apps[0]!.root, '.fudic', 'folder', unit.name);

/** Where a laid file goes: a page with a nonce to fill under `pages/`, anything else under `public/`. */
export const placeOf = (laid: LaidFile): string => join(laid.kind === 'dynamic-page' ? 'pages' : 'public', laid.path);

/** The URL a file is asked at: a page by its path (`/about`), anything else by its own. */
export const servedAt = (laid: LaidFile): string => laid.page ?? laid.path;

export interface ServedFile {
  /** Relative to the prepared folder, POSIX. */
  readonly file: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** `files.json`: every file served as it is, by the URL it is asked at, with its headers. */
export function servedFiles(layout: readonly LaidFile[], plan: ReturnType<typeof headerPlan>): Readonly<Record<string, ServedFile>> {
  return Object.fromEntries(
    layout
      .filter((laid) => laid.kind !== 'dynamic-page')
      .map((laid) => [servedAt(laid), { file: placeOf(laid).replace(/\\/gu, '/'), headers: headersAt(plan, servedAt(laid)) }]),
  );
}

const fail = (unit: DeployUnit, message: string): Prepared => ({ unit, dir: '', diagnostics: [FUD1622({ target: TARGET, message })] });

export async function prepareUnit(unit: DeployUnit, io: DeployIo): Promise<Prepared> {
  const entries = serverEntries(unit.apps[0]!.root);
  if (entries === undefined) return fail(unit, 'the project needs @fudic/server: pnpm add -D @fudic/server');
  const dir = preparedDir(unit);
  rmSync(dir, { recursive: true, force: true });

  const layout = assetLayout(unit);
  for (const laid of layout) {
    const to = join(dir, placeOf(laid));
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(laid.from, to);
  }
  const plan = headerPlan(unit);
  writeFileSync(join(dir, 'files.json'), `${JSON.stringify(servedFiles(layout, plan), null, 2)}\n`);
  writeFileSync(join(dir, 'function.mjs'), functionModule(unit, entries));
  copyFileSync(join(RUNTIME, 'serve.mjs'), join(dir, 'serve.mjs'));
  io.log(`  ${layout.length} files, ${layout.filter((laid) => laid.kind === 'dynamic-page').length} of them for the function`);

  const { maxFiles } = optionsOf(unit);
  const found: FudDiagnostic[] = [...plan.diagnostics];
  if (maxFiles !== undefined && layout.length > maxFiles) {
    found.push(FUD1622({ target: TARGET, message: `group "${unit.name}" has ${layout.length} files, and maxFiles is ${maxFiles}` }));
  }
  return { unit, dir, diagnostics: found };
}
