import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD0788`. */
export interface FUD0788Params {
  /** The library, by the name `--project` takes. */
  readonly project: string;
}

/** `fudic g sw` aimed at a library, which is not served and so has no Service Worker (finding CLI-38). */
export const FUD0788 = (p: FUD0788Params): ProjectDiagnostic =>
  project(
    'FUD0788',
    'error',
    `${p.project} is a library, and a library is not served: the Service Worker belongs to the apps that use it`,
  );
