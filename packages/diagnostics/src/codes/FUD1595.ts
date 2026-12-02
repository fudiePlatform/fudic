import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** `fudic guide eject` with no names and no `--all` where there is no terminal to ask in (SDD-89). */
export const FUD1595 = (): ProjectDiagnostic =>
  project(
    'FUD1595',
    'error',
    'fudic guide eject needs the pieces to extract: name them (fudic guide eject input tokens) or use --all',
  );
