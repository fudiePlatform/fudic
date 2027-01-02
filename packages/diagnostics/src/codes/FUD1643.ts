import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD1643`. */
export type FUD1643Params = SourceInput & {
  /** Two markers in one `<head>`, or one outside the `<head>` of a page or a layout. */
  readonly problem: 'twice' | 'outside-head';
};

/** The `fudic:icons` marker twice in a `<head>`, or anywhere but the one of a page or a layout (SDD-96). */
export const FUD1643 = (p: FUD1643Params): SourceDiagnostic =>
  source(
    'FUD1643',
    'error',
    p.problem === 'twice'
      ? 'this <head> already says where its icons go: keep one <link> to "fudic:icons"'
      : 'where the icons go is the page\'s to say, or its layout\'s: the <link> to "fudic:icons" goes directly inside the <head> of one of them',
    p,
  );
