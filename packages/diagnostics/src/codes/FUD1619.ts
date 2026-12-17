import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1619`. */
export interface FUD1619Params {
  readonly group: string;
  /** What Wrangler said, without its stack. */
  readonly message: string;
}

/** Wrangler failed to publish a group (SDD-92 §3.9). */
export const FUD1619 = (p: FUD1619Params): ProjectDiagnostic =>
  project('FUD1619', 'error', `wrangler could not publish group "${p.group}": ${p.message}`);
