import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1614`. */
export interface FUD1614Params {
  readonly group: string;
  /** The `base` both apps take. */
  readonly base: string;
  /** The two apps, by id or folder. */
  readonly apps: readonly [string, string];
}

/** Two apps of one deploy group have the same `base` (SDD-92 §4.2). */
export const FUD1614 = (p: FUD1614Params): ProjectDiagnostic =>
  project(
    'FUD1614',
    'error',
    `${p.apps[0]} and ${p.apps[1]} go out together in group "${p.group}" and both live at "${p.base}": give one of them another base`,
  );
