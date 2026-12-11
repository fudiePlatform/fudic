import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1612`. */
export type FUD1612Params =
  /** More rules than Cloudflare takes. */
  | { readonly problem: 'rules'; readonly group: string; readonly rules: number; readonly max: number }
  /** A line longer than Cloudflare takes. */
  | { readonly problem: 'line'; readonly group: string; readonly pattern: string; readonly length: number; readonly max: number };

/** The header plan of a group does not fit in Cloudflare's `_headers` (SDD-92 §4.4). */
export const FUD1612 = (p: FUD1612Params): ProjectDiagnostic =>
  project(
    'FUD1612',
    'error',
    p.problem === 'rules'
      ? `the headers of group "${p.group}" need ${p.rules} rules in _headers, and Cloudflare takes ${p.max}: join rules of assets.headers`
      : `a header of ${p.pattern} in group "${p.group}" is a line of ${p.length} characters in _headers, and Cloudflare takes ${p.max}: shorten it`,
  );
