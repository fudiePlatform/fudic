import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD1642`. */
export interface FUD1642Params extends SourceInput {
  /** The name after `--guide-icon-`. */
  readonly name: string;
  /** The icons there are, in alphabetical order. */
  readonly names: readonly string[];
}

/** CSS reads `var(--guide-icon-…)` of an icon there is not (SDD-96). */
export const FUD1642 = (p: FUD1642Params): SourceDiagnostic =>
  source(
    'FUD1642',
    'error',
    `there is no icon "${p.name}"` +
      (p.names.length === 0 ? ': the project has none' : `; there are: ${p.names.join(', ')}`),
    p,
  );
