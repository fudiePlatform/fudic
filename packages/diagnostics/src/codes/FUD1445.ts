import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD1445`. */
export interface FUD1445Params extends SourceInput {
  /** The heading as written, e.g. `h2`. */
  readonly tag: string;
}

/** A heading inside a component's shadow root, whose level the component fixes wherever it goes (finding 59). */
export const FUD1445 = (p: FUD1445Params): SourceDiagnostic =>
  source(
    'FUD1445',
    'warning',
    `<${p.tag}> inside a component fixes its level wherever the component goes: give it a <slot> and let the page write the heading at the level it needs`,
    p,
  );
