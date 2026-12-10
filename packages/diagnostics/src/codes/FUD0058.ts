import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD0058`. */
export interface FUD0058Params extends SourceInput {
  /** The reserved word written after the `@`, e.g. `import`. */
  readonly word: string;
}

/** A JavaScript reserved word right after `@`, which no implicit expression can start with (finding 11). */
export const FUD0058 = (p: FUD0058Params): SourceDiagnostic =>
  source(
    'FUD0058',
    'error',
    `\`@${p.word}\` is not an expression: \`${p.word}\` is a reserved word. For a literal \`@\`, write \`@@${p.word}\``,
    p,
  );
