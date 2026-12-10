import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/** Parameters of `FUD1557`. */
export interface FUD1557Params extends FileInput {
  /** The path line as written. */
  readonly pattern: string;
}

/** A path of `assets.headers` with a comma, which reads as one path and not as a list (SDD-84). */
export const FUD1557 = (p: FUD1557Params): FileDiagnostic =>
  file(
    'FUD1557',
    'warning',
    `${p.pattern} is one path with a comma in it: a comma does not separate paths, write each one on its own line above the headers`,
    p,
  );
