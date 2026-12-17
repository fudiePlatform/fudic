import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1617`. */
export interface FUD1617Params {
  readonly group: string;
  /** The compressed Worker, in bytes. */
  readonly size: number;
  /** `deploy.cloudflare.limits.workerSize`, in bytes. */
  readonly max: number;
}

const kib = (bytes: number): string => `${Math.round(bytes / 1024)} KiB`;

/** The compressed Worker is larger than the plan takes (SDD-92 §3.9). */
export const FUD1617 = (p: FUD1617Params): ProjectDiagnostic =>
  project(
    'FUD1617',
    'error',
    `the Worker of group "${p.group}" is ${kib(p.size)} compressed, and the plan takes ${kib(p.max)} (deploy.cloudflare.limits.workerSize)`,
  );
