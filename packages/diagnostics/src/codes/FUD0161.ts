import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** A `<script>` of code that carries an inline body where it cannot run (SDD-10, finding 50). */
export const FUD0161 = (p: SourceInput): SourceDiagnostic =>
  source(
    'FUD0161',
    'error',
    'a `<script>` of code can carry a body only in a route, a page or a layout, outside @if, @foreach and the other blocks: in a component, a snippet or a block it would never run. Move the code to a file and reference it with `src`, or to the route or layout',
    p,
  );
