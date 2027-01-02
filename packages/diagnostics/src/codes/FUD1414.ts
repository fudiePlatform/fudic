import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/** A write, or an event of `fudic_record`, on a piece a person has locked (SDD-77 §4.6). */
export const FUD1414 = (p: FileInput): FileDiagnostic =>
  file('FUD1414', 'error', `${p.file} is locked: only the user can reopen it`, p);
