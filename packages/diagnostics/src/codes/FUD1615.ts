import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1615`. */
export interface FUD1615Params {
  readonly target: string;
  /** What is missing: the connector's package, or the tool it runs (`wrangler`). */
  readonly missing: string;
  /** The command that installs it. */
  readonly install: string;
}

/** A deploy target's connector, or its tool, is not installed in the project (SDD-92 §3.9). */
export const FUD1615 = (p: FUD1615Params): ProjectDiagnostic =>
  project('FUD1615', 'error', `deploying to "${p.target}" needs ${p.missing}, which the project does not have: run \`${p.install}\``);
