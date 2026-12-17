import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1630`. */
export interface FUD1630Params {
  /** The connector's package. */
  readonly name: string;
  /** Its version, as its `package.json` says; `''` when it says none. */
  readonly version: string;
  /** The contract it speaks: `0` when it has none, or exports `adapter`. */
  readonly contract: number;
  /** The contract this fudic speaks. */
  readonly expected: number;
}

/** A connector written for another contract than the one this fudic speaks (SDD-94 §3.5). */
export const FUD1630 = (p: FUD1630Params): ProjectDiagnostic =>
  project(
    'FUD1630',
    'error',
    `connector ${p.name}${p.version === '' ? '' : ` ${p.version}`} speaks contract ${p.contract} and this fudic speaks ${p.expected}: ${
      p.contract < p.expected ? `update ${p.name}` : 'update fudic'
    }`,
  );
