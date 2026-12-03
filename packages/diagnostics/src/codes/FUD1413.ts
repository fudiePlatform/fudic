import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/** Parameters of `FUD1413`; `file` is the piece's `.test.ts`. */
export type FUD1413Params = FileInput;

/**
 * The unit tests of a piece changed after they were red: in `view` the view is written to pass
 * them, and a test changed there is a decision the user takes (SDD-77 §4.4, finding 101).
 */
export const FUD1413 = (p: FUD1413Params): FileDiagnostic =>
  file('FUD1413', 'warning', `${p.file} changed after its tests were red: the view is written to pass them, not the other way round`, p);
