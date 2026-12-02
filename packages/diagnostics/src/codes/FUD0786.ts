import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD0786`. */
export interface FUD0786Params {
  /** The name `--project` gave. */
  readonly project: string;
  /** Where each project of that name is, as the command shows paths. */
  readonly paths: readonly string[];
}

/** `--project <name>` names several projects of the workspace, none nearer than the others (finding CLI-5). */
export const FUD0786 = (p: FUD0786Params): ProjectDiagnostic =>
  project(
    'FUD0786',
    'error',
    `--project ${p.project}: more than one project has that name (${p.paths.join(', ')}); run the command inside the one you mean`,
  );
