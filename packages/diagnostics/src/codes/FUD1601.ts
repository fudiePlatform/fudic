import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** The development certificate is not trusted: the browser will warn (SDD-90). */
export const FUD1601 = (): ProjectDiagnostic =>
  project(
    'FUD1601',
    'warning',
    'the development certificate is not trusted, so the browser will warn about it: run fudic cert --trust',
  );
