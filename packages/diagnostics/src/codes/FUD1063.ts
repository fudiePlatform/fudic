import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD1063`. */
export type FUD1063Params = SourceInput & {
  /** The keyword that opens the line: `type`, `get`, `rule`, `validate-on`… */
  readonly keyword: string;
  /** For an option that takes a value instead of a name (`validate-on`, `validity`): the ones it takes. */
  readonly values?: readonly string[];
};

/** A `.fudapi` declaration without its name, or an option without its value (SDD-60). */
export const FUD1063 = (p: FUD1063Params): SourceDiagnostic =>
  source(
    'FUD1063',
    'error',
    p.values === undefined
      ? `\`${p.keyword}\` needs a name`
      : `\`${p.keyword}\` needs a value: ${p.values.map((v) => `\`${v}\``).join(', ')}`,
    p,
  );
