import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD1156`. */
export interface FUD1156Params extends SourceInput {
  /** The expression as written: `count`, `cart.total`. */
  readonly name: string;
}

/** A signal written in the view where its value is meant (SDD-61). */
export const FUD1156 = (p: FUD1156Params): SourceDiagnostic =>
  source('FUD1156', 'error', `\`${p.name}\` is a signal: write \`${p.name}()\` to read its value`, p);
