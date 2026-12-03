import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/**
 * A `@foreach` header written `var x in xs`, the habit of C# and of JavaScript's `for…in`: `in`
 * walks the keys of an object, not the items of a list (finding 119).
 */
export const FUD0544 = (p: SourceInput): SourceDiagnostic =>
  source('FUD0544', 'error', 'a `@foreach` goes over a list with `const x of xs`: `in` walks the keys of an object, not its items', p);
