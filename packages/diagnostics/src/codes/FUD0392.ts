import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/** Parameters of `FUD0392`. */
export type FUD0392Params = FileInput &
  (
    | {
        /** The `ttl` of a route's `load` line; `file` is the route. */
        readonly where: 'load';
        /** The TTL as declared. */
        readonly ttl: unknown;
      }
    | {
        /** A resource rule of `sw.json`; `file` is that `sw.json`. */
        readonly where: 'resource';
        /** The resource name. */
        readonly name: string;
        /** The TTL as declared. */
        readonly ttl: unknown;
      }
  );

/** A TTL that is not `30s`/`5m`/`2h`/`7d` (SDD-20). */
export const FUD0392 = (p: FUD0392Params): FileDiagnostic =>
  file(
    'FUD0392',
    'warning',
    p.where === 'load'
      ? `the ttl "${String(p.ttl)}" of the load line is invalid (expected 30s/5m/2h/7d)`
      : `${p.file}: resource "${p.name}" has an invalid ttl "${String(p.ttl)}" (expected 30s/5m/2h/7d)`,
    p,
  );
