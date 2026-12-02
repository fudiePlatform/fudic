import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/** Parameters of `FUD1592`; `file` is the `fudic.json` of the entry whose chain holds both. */
export interface FUD1592Params extends FileInput {
  /** The guide's file both extract, like `input.css`. */
  readonly name: string;
  /** The package the chain puts first. */
  readonly first: string;
  /** The package the chain puts after it: the one that wins. */
  readonly second: string;
}

/** Two packages of a chain, neither depending on the other, extract the same file of the guide (SDD-89). */
export const FUD1592 = (p: FUD1592Params): FileDiagnostic =>
  file(
    'FUD1592',
    'error',
    `"${p.first}" and "${p.second}" both extract ${p.name} and neither depends on the other: ` +
      `"${p.second}" wins for now; keep the piece in one of them, or extract it in this project`,
    p,
  );
