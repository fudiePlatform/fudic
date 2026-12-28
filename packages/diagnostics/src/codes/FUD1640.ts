import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD1640`. */
export interface FUD1640Params extends SourceInput {
  /** The component the value is given to. */
  readonly tag: string;
  /** Its prop of type `Icon`. */
  readonly prop: string;
}

/** The value of a prop of type `Icon` cannot be read when the page is compiled (SDD-96). */
export const FUD1640 = (p: FUD1640Params): SourceDiagnostic =>
  source(
    'FUD1640',
    'error',
    `fudic cannot tell which icons "${p.prop}" of <${p.tag}> may be, and the page would lack them: ` +
      'choose from an object of @code, const ICONS: Record<string, Icon> = { ok: "check", ko: "error" }, and write ICONS[state] ?? "error"',
    p,
  );
