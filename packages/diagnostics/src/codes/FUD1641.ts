import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/** Parameters of `FUD1641`; `file` is the file of `icons/`. */
export interface FUD1641Params extends FileInput {
  /** What it lacks: a name an icon can have, one `<svg>`, or its `viewBox`. */
  readonly problem: 'name' | 'svg' | 'viewBox';
}

const REASONS: Readonly<Record<FUD1641Params['problem'], string>> = {
  name: 'its name may only have lowercase letters, digits and hyphens between them',
  svg: 'it is not one <svg> element',
  viewBox: 'its <svg> has no viewBox, and without one it cannot be scaled',
};

/** A file of the guide's `icons/` that cannot be an icon (SDD-96). */
export const FUD1641 = (p: FUD1641Params): FileDiagnostic =>
  file('FUD1641', 'error', `${p.file} is not an icon: ${REASONS[p.problem]}`, p);
