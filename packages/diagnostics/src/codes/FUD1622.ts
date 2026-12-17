import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1622`. */
export interface FUD1622Params {
  /** The connector's target: `cloudflare`, or its package's name. */
  readonly target: string;
  /** What went wrong, in the connector's words: one English line, no trailing period. */
  readonly message: string;
}

/** A connector stops the build or the deploy of a group, in its own words (SDD-92 §8.2). */
export const FUD1622 = (p: FUD1622Params): ProjectDiagnostic =>
  project('FUD1622', 'error', `${p.target}: ${p.message}`);
