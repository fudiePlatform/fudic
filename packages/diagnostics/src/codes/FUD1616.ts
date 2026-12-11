import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1616`. */
export interface FUD1616Params {
  readonly group: string;
  /** What Wrangler said, with the file and line of the server code when it names them. */
  readonly message: string;
}

/** The server code imports something the Worker does not have (SDD-92 §3.9). */
export const FUD1616 = (p: FUD1616Params): ProjectDiagnostic =>
  project('FUD1616', 'error', `the Worker of group "${p.group}" cannot be bundled: ${p.message}`);
