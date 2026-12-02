import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1593`. */
export interface FUD1593Params {
  /** The name given to `fudic guide eject`. */
  readonly name: string;
  /** The names the guide has, in the order of `fudic guide list`. */
  readonly names: readonly string[];
}

/** `fudic guide eject` of a name the guide does not have (SDD-89). */
export const FUD1593 = (p: FUD1593Params): ProjectDiagnostic =>
  project('FUD1593', 'error', `the style guide has no "${p.name}"; it has: ${p.names.join(', ')}`);
