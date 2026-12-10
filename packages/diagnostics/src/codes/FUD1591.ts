import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD1591`. */
export type FUD1591Params = SourceInput & {
  /** Two markers in one composed page, or one outside the `<head>` of a layout. */
  readonly problem: 'twice' | 'outside-layout';
};

/** The `fudic:css` marker twice in a page, or anywhere but the `<head>` of a layout (SDD-89). */
export const FUD1591 = (p: FUD1591Params): SourceDiagnostic =>
  source(
    'FUD1591',
    'error',
    p.problem === 'twice'
      ? 'the page already has a <link rel="stylesheet" href="fudic:css">: a page has one stylesheet, keep one marker'
      : 'the page\'s stylesheet is the layout\'s: <link rel="stylesheet" href="fudic:css"> goes directly inside the <head> of a layout',
    p,
  );
