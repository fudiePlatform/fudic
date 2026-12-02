import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/** Parameters of `FUD1590`; `file` is the stray sheet in the `guide.pieces` folder. */
export interface FUD1590Params extends FileInput {
  /** The folder `guide.pieces` names, as written. */
  readonly folder: string;
}

/** A sheet of `guide.pieces` that replaces no file of the guide and no extracted `guide.css` imports (SDD-89). */
export const FUD1590 = (p: FUD1590Params): FileDiagnostic =>
  file(
    'FUD1590',
    'warning',
    `${p.file} replaces no file of the style guide and no guide.css in "${p.folder}" imports it: ` +
      'name it after the file it replaces, or import it from an extracted guide.css',
    p,
  );
