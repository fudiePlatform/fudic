import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD1445`. */
export interface FUD1445Params extends SourceInput {
  /** The heading as written, e.g. `h2`. */
  readonly tag: string;
}

/** A heading inside a component's shadow root, where the page's outline does not count it (finding 59). */
export const FUD1445 = (p: FUD1445Params): SourceDiagnostic =>
  source(
    'FUD1445',
    'warning',
    `<${p.tag}> inside a component is left out of the page's outline: write it in the page and give it a <slot>`,
    p,
  );
