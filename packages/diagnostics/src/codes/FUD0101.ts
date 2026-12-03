import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/**
 * `@bind-Value=…` or `@bind=…`: Blazor's two-way binding, which fudic does not have. The value
 * goes down by an attribute or a property and comes up by an event, or a form binds it with
 * `control=` (finding 119).
 */
export const FUD0101 = (p: SourceInput): SourceDiagnostic =>
  source(
    'FUD0101',
    'error',
    'there is no two-way binding: write the value with `value=@name()` and read it back with `@input=@typed`, or bind a form control with `control=@form.field`',
    p,
  );
