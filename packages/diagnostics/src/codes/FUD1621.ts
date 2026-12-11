import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1621`. */
export interface FUD1621Params {
  /** The group. */
  readonly group: string;
  /** The Wrangler files its apps read, two or more. */
  readonly files: readonly string[];
}

/** The apps of one deploy group read different Wrangler files (SDD-92 §3.8). */
export const FUD1621 = (p: FUD1621Params): ProjectDiagnostic =>
  project(
    'FUD1621',
    'error',
    `the apps of group "${p.group}" read different Wrangler files (${p.files.join(', ')}): a group has one, wrangler.${p.group}.jsonc where its apps meet`,
  );
