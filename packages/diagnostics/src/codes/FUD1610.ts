import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1610`. */
export type FUD1610Params =
  /** No app of the project declares `deploy`. */
  | { readonly reason: 'none' }
  /** The app declares `deploy` with `target: "static"`. */
  | { readonly reason: 'static'; readonly app: string };

/** `fudic deploy` has nothing to publish (SDD-92 §3.9). */
export const FUD1610 = (p: FUD1610Params): ProjectDiagnostic =>
  project(
    'FUD1610',
    'error',
    p.reason === 'none'
      ? 'fudic deploy found no app with "deploy" in its fudic.json: add one with `fudic add <target>`'
      : `${p.app} deploys to "static": its dist/ is ready for any file server, and there is nothing for fudic deploy to publish`,
  );
