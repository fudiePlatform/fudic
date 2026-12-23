import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/** Parameters of `FUD1551`. */
export interface FUD1551Params extends FileInput {
  /** The path of the rule. */
  readonly pattern: string;
  /** One file the Service Worker keeps and the rule covers. */
  readonly path: string;
  /** `immutable`, or `max-age=…` of a day or more. */
  readonly directive: string;
}

/** A long HTTP cache on a file the Service Worker keeps: it is kept twice (SDD-84). */
export const FUD1551 = (p: FUD1551Params): FileDiagnostic =>
  file(
    'FUD1551',
    'warning',
    `${p.directive} on ${p.pattern} keeps ${p.path} twice: the Service Worker keeps it, and the browser serves it from its HTTP cache past the worker`,
    p,
  );
