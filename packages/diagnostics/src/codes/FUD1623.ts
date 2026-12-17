import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1623`. */
export interface FUD1623Params {
  /** The connector's target: `cloudflare`, or its package's name. */
  readonly target: string;
  /** What is worth a look, in the connector's words: one English line, no trailing period. */
  readonly message: string;
}

/** A connector warns about a group it still publishes, in its own words (SDD-92 §8.2). */
export const FUD1623 = (p: FUD1623Params): ProjectDiagnostic =>
  project('FUD1623', 'warning', `${p.target}: ${p.message}`);
