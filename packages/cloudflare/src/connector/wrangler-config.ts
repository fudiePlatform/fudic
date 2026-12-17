/**
 * `wrangler.json` of a prepared group (SDD-92 §3.8): the developer's Wrangler file — what is the
 * account's: domain and routes, `vars`, bindings of its own, `compatibility_date`, `observability`
 * — plus what fudic owns: `name` (the group), `main`, `assets`, `upload_source_maps` and the
 * `FUDIC_UPLOADS` binding. A key of fudic's the file writes with another value is `FUD1611`. Each
 * environment of its `env` is written whole: its Worker `<group>-<env>`, its own bucket.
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
  /** Whether an app of the group asks for source maps (`build.sourcemap`): then the Worker's go up too. */
  readonly sourcemaps: boolean;
}

/** The Worker of a group, or of one of its environments: `<group>-<env>`. */
export const workerOf = (group: string, env?: string): string => (env === undefined ? group : `${group}-${env}`);

/** The bucket of a group's uploads, or of one of its environments. */
export const bucketOf = (group: string, env?: string): string => (env === undefined ? `${group}-uploads` : `${group}-uploads-${env}`);

interface R2Binding {
  readonly binding?: unknown;
  readonly bucket_name?: unknown;
}

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** The environments the developer's file declares, by name, with what each says. */
export function environmentsOf(developer: Readonly<Record<string, unknown>>): Readonly<Record<string, Readonly<Record<string, unknown>>>> {
  const env = developer['env'];
  return isObject(env) ? Object.fromEntries(Object.entries(env).filter((entry): entry is [string, Readonly<Record<string, unknown>>] => isObject(entry[1]))) : {};
}

/** What one block of the file (the top, or `env.<name>`) writes against fudic's keys. */
function blockClashes(block: Readonly<Record<string, unknown>>, own: OwnKeys, env: string | undefined, file: string): FudDiagnostic[] {
  const out: FudDiagnostic[] = [];
  const at = env === undefined ? '' : `env.${env}.`;
  const clash = (key: string, expected: string): void => void out.push(FUD1611({ file, key: `${at}${key}`, expected }));
  const worker = workerOf(own.group, env);
  const bucket = bucketOf(own.group, env);
  if (block['name'] !== undefined && block['name'] !== worker) clash('name', env === undefined ? `"${worker}", the group` : `"${worker}", the group and its environment`);
  if (block['main'] !== undefined) clash('main', 'the Worker it prepares');
  if (block['assets'] !== undefined) clash('assets', 'the files of the group');
  if (block['upload_source_maps'] !== undefined && block['upload_source_maps'] !== own.sourcemaps) {
    clash('upload_source_maps', `${own.sourcemaps}, as build.sourcemap of the group's apps says`);
  }
  const buckets = Array.isArray(block['r2_buckets']) ? (block['r2_buckets'] as R2Binding[]) : [];
  const mine = buckets.find((b) => b.binding === UPLOADS_BINDING);
  if (mine !== undefined && mine.bucket_name !== bucket) clash(UPLOADS_BINDING, `the bucket "${bucket}"`);
  return out;
}

/** What `developer` (the file, read) writes against fudic's keys, at its top and in each `env`. */
export function ownedClashes(developer: Readonly<Record<string, unknown>>, own: OwnKeys, file: string): readonly FudDiagnostic[] {
  return [
    ...blockClashes(developer, own, undefined, file),
    ...Object.entries(environmentsOf(developer)).flatMap(([name, block]) => blockClashes(block, own, name, file)),
  ];
}

/**
 * One block of the configuration: what the developer wrote in it, with fudic's keys. An
 * environment gets every key of fudic's written out, so nothing depends on what Wrangler inherits.
 */
function ownBlock(block: Readonly<Record<string, unknown>>, own: OwnKeys, date: string, flags: readonly string[], env?: string): Record<string, unknown> {
  const buckets = (Array.isArray(block['r2_buckets']) ? (block['r2_buckets'] as R2Binding[]) : []).filter((b) => b.binding !== UPLOADS_BINDING);
  return {
    ...block,
    name: workerOf(own.group, env),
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
    // The Worker's maps go up only when the apps ask for maps: they are most of its upload.
    upload_source_maps: own.sourcemaps,
    ...(own.uploads || buckets.length > 0
      ? { r2_buckets: [...buckets, ...(own.uploads ? [{ binding: UPLOADS_BINDING, bucket_name: bucketOf(own.group, env) }] : [])] }
      : {}),
  };
}

const flagsOf = (block: Readonly<Record<string, unknown>>): readonly string[] | undefined =>
  Array.isArray(block['compatibility_flags']) ? (block['compatibility_flags'] as string[]) : undefined;

/** The configuration Wrangler takes for the group: the developer's, with fudic's keys, in every environment too. */
export function wranglerConfig(developer: Readonly<Record<string, unknown>>, own: OwnKeys): Record<string, unknown> {
  const flags = flagsOf(developer) ?? [];
  const date = typeof developer['compatibility_date'] === 'string' ? developer['compatibility_date'] : DEFAULT_COMPATIBILITY_DATE;
  const environments = Object.entries(environmentsOf(developer));
  const top = ownBlock(developer, own, date, flags);
  if (environments.length === 0) return top;
  return {
    ...top,
    env: Object.fromEntries(
      environments.map(([name, block]) => {
        const at = typeof block['compatibility_date'] === 'string' ? block['compatibility_date'] : date;
        return [name, ownBlock(block, own, at, flagsOf(block) ?? flags, name)];
      }),
    ),
  };
}
