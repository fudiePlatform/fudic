import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD1154`. */
export interface FUD1154Params extends SourceInput {
  /** The tag as written: `myapp-alert`. */
  readonly tag: string;
  /** The required props the tag does not write, in the order the contract declares them. */
  readonly props: readonly string[];
}

/** A component used without one of its required props (SDD-61). */
export const FUD1154 = (p: FUD1154Params): SourceDiagnostic =>
  source(
    'FUD1154',
    'error',
    `<${p.tag}> needs the prop${p.props.length === 1 ? '' : 's'} ${p.props.map((prop) => `\`${prop}\``).join(', ')}`,
    p,
  );
