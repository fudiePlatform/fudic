import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD0295`. */
export interface FUD0295Params extends SourceInput {
  /** The bus name the binding listens to. */
  readonly name: string;
  /** The emitted name closest to it, when one is close enough. */
  readonly closest?: string;
}

/** A `bus:` binding that listens to a name no component of the app emits (finding 66). */
export const FUD0295 = (p: FUD0295Params): SourceDiagnostic =>
  source(
    'FUD0295',
    'warning',
    `no component emits "${p.name}", so bus:${p.name} never fires` +
      (p.closest === undefined ? '' : `; did you mean "${p.closest}"?`),
    p,
  );
