import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1618`. */
export type FUD1618Params =
  /** More files than a version takes. */
  | { readonly problem: 'count'; readonly group: string; readonly files: number; readonly max: number }
  /** One file larger than Cloudflare serves. */
  | { readonly problem: 'size'; readonly group: string; readonly file: string; readonly size: number; readonly max: number };

const mib = (bytes: number): string => `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MiB`;

/** The files of a group do not fit in a Cloudflare version (SDD-92 §3.9). */
export const FUD1618 = (p: FUD1618Params): ProjectDiagnostic =>
  project(
    'FUD1618',
    'error',
    p.problem === 'count'
      ? `group "${p.group}" has ${p.files} files, and a version takes ${p.max} (deploy.cloudflare.limits.files)`
      : `${p.file} of group "${p.group}" is ${mib(p.size)}, and Cloudflare serves files of at most ${mib(p.max)}`,
  );
