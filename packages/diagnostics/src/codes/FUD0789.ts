import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD0789`. */
export interface FUD0789Params {
  /** The app, by the name `--project` takes. */
  readonly project: string;
}

/** `fudic g sw` in an app whose `sw.json` and `sw.headers` are both there already (finding CLI-38). */
export const FUD0789 = (p: FUD0789Params): ProjectDiagnostic =>
  project(
    'FUD0789',
    'error',
    `${p.project} already has a Service Worker: its sw.json and sw.headers are there. Edit them, or add --force to write them anew`,
  );
