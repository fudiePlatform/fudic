import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1412`. */
export interface FUD1412Params {
  /** The name `fudic_generate` was given. */
  readonly name: string;
  /** The prefix of the project the component goes in. */
  readonly prefix: string;
}

/**
 * `fudic_generate` of a component whose name carries a hyphen but not the project's prefix: the
 * CLI takes such a name as the whole tag, and the component would be born without the prefix
 * (finding 101).
 */
export const FUD1412 = (p: FUD1412Params): ProjectDiagnostic =>
  project(
    'FUD1412',
    'error',
    `"${p.name}" has a hyphen, so it would be the whole tag, without the project's prefix "${p.prefix}": pass it with the prefix ("${p.prefix}-${p.name}"), or tag: true if the user asked for <${p.name}> as it is`,
  );
