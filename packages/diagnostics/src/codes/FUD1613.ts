import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1613`. */
export interface FUD1613Params {
  /** Where the limit is written: `serve.uploads.maxFileSize`, or `<id> <function>.<slot>`. */
  readonly field: string;
  /** The limit, in bytes. */
  readonly bytes: number;
  /** The plan's largest request body, in bytes. */
  readonly body: number;
}

const mb = (bytes: number): string => `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;

/** An upload limit above the largest body the Cloudflare plan takes (SDD-92 §4.6). */
export const FUD1613 = (p: FUD1613Params): ProjectDiagnostic =>
  project(
    'FUD1613',
    'error',
    `${p.field} lets a file be ${mb(p.bytes)}, and the plan takes a request of ${mb(p.body)} (deploy.cloudflare.limits.body): ` +
      'lower the limit, or raise limits.body if your plan takes more',
  );
