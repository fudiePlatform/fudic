import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD0447`. */
export interface FUD0447Params {
  /** The target requested. */
  readonly target: string;
  /** The targets fudic itself publishes. */
  readonly available: readonly string[];
}

/** A deploy target names no connector: not one of fudic's, nor a package of the project that exports one (SDD-22, SDD-92). */
export const FUD0447 = (p: FUD0447Params): ProjectDiagnostic =>
  project(
    'FUD0447',
    'error',
    `connector '${p.target}' is not available; fudic's: ${p.available.join(', ')}; any other connector is the name of its package, installed in the project`,
  );
