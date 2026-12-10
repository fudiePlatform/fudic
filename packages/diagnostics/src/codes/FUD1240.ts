import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/**
 * Parameters of `FUD1240`; `file` is the piece `g api` was given. `create`, when it is there, is
 * the command that creates it: the piece does not exist yet, which is a different thing from not
 * being a route or a component (CLI-16).
 */
export type FUD1240Params = FileInput & { readonly create?: string };

/** `g api` on something that is neither a route nor a component, or on nothing yet (SDD-66). */
export const FUD1240 = (p: FUD1240Params): FileDiagnostic =>
  file(
    'FUD1240',
    'error',
    p.create === undefined
      ? `${p.file} is not a route or a component: only they have a server. Name one by its file or folder (src/routes/index.fud, src/components/app-card), its URL (/, /about) or its tag (app-card)`
      : `${p.file} does not exist: create it first with ${p.create}, then give it its server`,
    p,
  );
