import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD1155`. */
export interface FUD1155Params extends SourceInput {
  /** The slot name as written. */
  readonly name: string;
  /** The slots of the component it goes into; empty when there is no component or it has none. */
  readonly slots: readonly string[];
}

/** A `slot=` that names no slot of the component it goes into (SDD-61). */
export const FUD1155 = (p: FUD1155Params): SourceDiagnostic =>
  source(
    'FUD1155',
    'error',
    p.slots.length === 0
      ? `no slot "${p.name}" here: the element is not inside a component with named slots`
      : `no slot "${p.name}" in the component it goes into: its slots are ${p.slots.map((slot) => `"${slot}"`).join(', ')}`,
    p,
  );
