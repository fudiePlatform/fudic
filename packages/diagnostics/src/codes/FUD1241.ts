import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/** Parameters of `FUD1241`; `file` is the library piece the command was given, or the `.fudapi` it would write. */
export type FUD1241Params = FileInput;

/** `g api`, `g middleware` or `g rule` in a library (SDD-66, CLI-12). */
export const FUD1241 = (p: FUD1241Params): FileDiagnostic =>
  file('FUD1241', 'error', `${p.file} belongs to a library: its server is not generated yet`, p);
