/**
 * `wrangler.json` of a prepared group (SDD-92 §3.8): the developer's Wrangler file — what is the
 * account's: domain and routes, `vars`, bindings of its own, `compatibility_date`, `observability`
 * — plus what fudic owns: `name` (the group), `main`, `assets`, `upload_source_maps` and the
 * `FUDIC_UPLOADS` binding. A key of fudic's the file writes with another value is `FUD1611`.
 */

import { FUD1611, type FudDiagnostic } from '@fudic/diagnostics';

/** The binding the uploads of a group wait in. */
export const UPLOADS_BINDING = 'FUDIC_UPLOADS';

/**
 * The compatibility flags fudic needs, added to the developer's. `enable_request_signal` is on by
 * itself from `REQUEST_SIGNAL_DATE`: named only for an older date, where workerd would warn it is not
 * needed.
 */
const REQUEST_SIGNAL_DATE = '2026-11-17';
const flagsFor = (date: string): readonly string[] =>
  date < REQUEST_SIGNAL_DATE ? ['nodejs_compat', 'enable_request_signal'] : ['nodejs_compat'];

/** The date of the runtime when the developer's file says none. */
export const DEFAULT_COMPATIBILITY_DATE = '2026-12-01';

/** What fudic writes into the configuration of a group. */
export interface OwnKeys {
  readonly group: string;
  /** The patterns the Worker answers before the files: the pages that kept their nonce token. */
  readonly workerFirst: readonly string[];
  /** Whether an app of the group receives files: then its bucket. */
  readonly uploads: boolean;
}

/** The bucket of a group's uploads. */
export const bucketOf = (group: string): string => `${group}-uploads`;

interface R2Binding {
  readonly binding?: unknown;
  readonly bucket_name?: unknown;
}

/** What `developer` (the file, read) writes against fudic's keys. */
export function ownedClashes(developer: Readonly<Record<string, unknown>>, own: OwnKeys, file: string): readonly FudDiagnostic[] {
  const out: FudDiagnostic[] = [];
  const clash = (key: string, expected: string): void => void out.push(FUD1611({ file, key, expected }));
  if (developer['name'] !== undefined && developer['name'] !== own.group) clash('name', `"${own.group}", the group`);
  if (developer['main'] !== undefined) clash('main', 'the Worker it prepares');
  if (developer['assets'] !== undefined) clash('assets', 'the files of the group');
  if (developer['upload_source_maps'] !== undefined && developer['upload_source_maps'] !== true) clash('upload_source_maps', 'true');
  const buckets = Array.isArray(developer['r2_buckets']) ? (developer['r2_buckets'] as R2Binding[]) : [];
  const mine = buckets.find((b) => b.binding === UPLOADS_BINDING);
  if (mine !== undefined && mine.bucket_name !== bucketOf(own.group)) clash(UPLOADS_BINDING, `the bucket "${bucketOf(own.group)}"`);
  return out;
}

/** The configuration Wrangler takes for the group: the developer's, with fudic's keys. */
export function wranglerConfig(developer: Readonly<Record<string, unknown>>, own: OwnKeys): Record<string, unknown> {
  const flags = Array.isArray(developer['compatibility_flags']) ? (developer['compatibility_flags'] as string[]) : [];
  const buckets = (Array.isArray(developer['r2_buckets']) ? (developer['r2_buckets'] as R2Binding[]) : []).filter((b) => b.binding !== UPLOADS_BINDING);
  const date = typeof developer['compatibility_date'] === 'string' ? developer['compatibility_date'] : DEFAULT_COMPATIBILITY_DATE;
  return {
    ...developer,
    name: own.group,
    main: 'worker.mjs',
    compatibility_date: date,
    compatibility_flags: [...new Set([...flags, ...flagsFor(date)])],
    assets: {
      directory: 'assets',
      binding: 'ASSETS',
      // `about.html` answers `/about` and `mcp/index.html` answers `/mcp/`: the URLs fudic writes,
      // with no redirect (the pages are laid so). What is no file goes to the Worker.
      html_handling: 'auto-trailing-slash',
      not_found_handling: 'none',
      ...(own.workerFirst.length > 0 ? { run_worker_first: own.workerFirst } : {}),
    },
    upload_source_maps: true,
    ...(own.uploads || buckets.length > 0
      ? { r2_buckets: [...buckets, ...(own.uploads ? [{ binding: UPLOADS_BINDING, bucket_name: bucketOf(own.group) }] : [])] }
      : {}),
  };
}
