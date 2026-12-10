import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/** Parameters of `FUD0449`. */
export interface FUD0449Params extends FileInput {
  /** It names no file at all: no such path, and no library of the workspace maps it (finding CLI-22). */
  readonly missing?: boolean;
}

/** `--layout <file>` names a file that is not a layout, or no file; `file` is it (SDD-22). */
export const FUD0449 = (p: FUD0449Params): FileDiagnostic =>
  file(
    'FUD0449',
    'error',
    p.missing === true
      ? `--layout ${p.file}: no such file (a path from where the command runs, or a library's href like @shop/ui/layouts/main.fud)`
      : `"${p.file}" is not a layout (no doctype + @RenderBody())`,
    p,
  );
