import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1602`. */
export interface FUD1602Params {
  /** Why: the output of the command that failed, or what was declined. */
  readonly reason: string;
}

/** `fudic cert --trust` could not add the certificate to the trust store (SDD-90). */
export const FUD1602 = (p: FUD1602Params): ProjectDiagnostic =>
  project('FUD1602', 'error', `the development certificate could not be trusted: ${p.reason}`);
