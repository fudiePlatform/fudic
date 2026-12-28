import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD1644`. */
export interface FUD1644Params extends SourceInput {
  /** The icon. */
  readonly name: string;
}

/** A page draws inline an icon that mixes colours of its own with the one of the text (SDD-96). */
export const FUD1644 = (p: FUD1644Params): SourceDiagnostic =>
  source(
    'FUD1644',
    'error',
    `the icon "${p.name}" mixes colours of its own with the colour of the text, which only a sprite can draw: ` +
      'add <link rel="preload" as="image" type="image/svg+xml" href="fudic:icons"> to the <head> of the page or of its layout',
    p,
  );
