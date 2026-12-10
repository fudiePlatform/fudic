import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD1157`. */
export interface FUD1157Params extends SourceInput {
  /** The name as written: `dialog`. */
  readonly name: string;
}

/** An element, which only exists in the browser, read by the view the server paints (SDD-61). */
export const FUD1157 = (p: FUD1157Params): SourceDiagnostic =>
  source(
    'FUD1157',
    'error',
    `\`${p.name}\` is an element, set by \`ref\` in the browser: read it in a handler or an effect`,
    p,
  );
