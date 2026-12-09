import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/** Parameters of `FUD1600`; `file` is the certificate or key that could not be written or read. */
export interface FUD1600Params extends FileInput {
  /** Why: the system error, or the check the new certificate failed. */
  readonly reason: string;
}

/** The development certificate cannot be created or read (SDD-90). */
export const FUD1600 = (p: FUD1600Params): FileDiagnostic =>
  file('FUD1600', 'error', `the development certificate cannot be created or read: ${p.reason}`, p);
