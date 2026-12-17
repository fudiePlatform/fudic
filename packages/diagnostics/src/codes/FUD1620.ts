import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1620`. */
export interface FUD1620Params {
  readonly header: string;
  /** Its value in `page.headers`. */
  readonly page: string;
  /** Its value in `assets.headers`, and the pattern of the rule. */
  readonly asset: string;
  readonly pattern: string;
}

/**
 * `page.headers` and `assets.headers` write one header with two values, and the host serves the
 * pages as files: it cannot tell a page from a file (SDD-92 §4.4).
 */
export const FUD1620 = (p: FUD1620Params): ProjectDiagnostic =>
  project(
    'FUD1620',
    'error',
    `${p.header} is "${p.page}" in page.headers and "${p.asset}" in assets.headers (${p.pattern}): ` +
      'the host serves the pages as files and cannot give them a different value; write the same one in both, or leave it to one',
  );
