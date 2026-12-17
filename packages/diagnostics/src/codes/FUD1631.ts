import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1631`. */
export interface FUD1631Params {
  /** The environment asked with `--env`. */
  readonly env: string;
  /** The group's Wrangler file, as shown to the person. */
  readonly file: string;
  /** The environments that file declares in `env`. */
  readonly declared: readonly string[];
}

/** `fudic deploy --env` with an environment the group's Wrangler file does not declare (SDD-94 §3.5). */
export const FUD1631 = (p: FUD1631Params): ProjectDiagnostic =>
  project(
    'FUD1631',
    'error',
    `environment "${p.env}" is not declared in ${p.file}: ${
      p.declared.length === 0 ? 'it declares none; add it under "env"' : `it declares ${p.declared.join(', ')}`
    }`,
  );
