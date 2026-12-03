import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD0100`. */
export interface FUD0100Params extends SourceInput {
  /** The event as written after `@`: `onclick`. */
  readonly written: string;
}

/**
 * `@onclick=…`: the habit of Razor and of HTML's `on*` attributes. It listens for an event named
 * `onclick`, which the browser never fires, so the handler would never run (finding 119).
 */
export const FUD0100 = (p: FUD0100Params): SourceDiagnostic =>
  source(
    'FUD0100',
    'error',
    `\`@${p.written}\` listens for an event named "${p.written}", which the browser never fires: write \`@${p.written.slice(2)}\``,
    p,
  );
