import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1611`. */
export interface FUD1611Params {
  /** The Wrangler file. */
  readonly file: string;
  /** The key fudic owns: `name`, `main`, `assets`, `upload_source_maps`, or the `FUDIC_UPLOADS` binding. */
  readonly key: string;
  /** What fudic writes there. */
  readonly expected: string;
}

/** The developer's Wrangler file writes a key fudic owns with another value (SDD-92 §3.8). */
export const FUD1611 = (p: FUD1611Params): ProjectDiagnostic =>
  project(
    'FUD1611',
    'error',
    `${p.file} writes "${p.key}", which fudic writes itself (${p.expected}): take it out of the file`,
  );
