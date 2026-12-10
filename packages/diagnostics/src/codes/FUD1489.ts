import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD1489`. */
export type FUD1489Params = SourceInput & {
  /** The size as written: `80kb`. */
  readonly text: string;
  /** The rule it is an argument of: `max-length`. */
  readonly rule: string;
};

/** A size with a unit given to a rule that does not measure files (SDD-81). */
export const FUD1489 = (p: FUD1489Params): SourceDiagnostic =>
  source(
    'FUD1489',
    'error',
    `\`${p.text}\` is a size, and \`${p.rule}\` does not measure files: write the number without \`kb\`, \`mb\` or \`gb\``,
    p,
  );
