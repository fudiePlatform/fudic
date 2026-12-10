import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** `fudic guide eject` in a workspace with no library that declares `guide.pieces` and no `--project` (SDD-89). */
export const FUD1594 = (): ProjectDiagnostic =>
  project(
    'FUD1594',
    'error',
    'no library of this workspace declares "guide": { "pieces" } to extract into: ' +
      'name the project with --project <name>',
  );
