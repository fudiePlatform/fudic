/**
 * What giving the certificate trust needs and says, the same on every system (SDD-90 §4.2):
 * the commands it runs go through `Exec`, so a test sees them without running them.
 */

import { spawnSync } from 'node:child_process';
import type { FudDiagnostic } from '@fudic/diagnostics';
import type { Certificate, CertFs } from '../create.js';

/** A command that ran: `status` is `null` when it could not start (not installed). */
export interface ExecResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs a command, without a shell, and waits for it: the system's tool may ask the user first. */
export type Exec = (command: string, args: readonly string[]) => ExecResult;

export const nodeExec: Exec = (command, args) => {
  const run = spawnSync(command, args, { encoding: 'utf8' });
  return { status: run.error === undefined ? run.status : null, stdout: run.stdout ?? '', stderr: run.stderr ?? '' };
};

export interface TrustContext {
  readonly home: string;
  readonly fs: CertFs;
  readonly exec: Exec;
  readonly env: Readonly<Record<string, string | undefined>>;
}

/** Whether the system trusts the certificate, and a line per place it looked. */
export interface TrustReport {
  readonly trusted: boolean;
  readonly lines: readonly string[];
}

/** What `--trust` or `--clean` did: a line per place, and what went wrong or is worth knowing. */
export interface TrustResult {
  readonly lines: readonly string[];
  readonly diagnostics: readonly FudDiagnostic[];
}

/** One system's trust store, as `fudic cert` uses it. */
export interface TrustStore {
  trust(certificate: Certificate): TrustResult;
  check(certificate: Certificate): TrustReport;
  /**
   * Out of the store. `null` is a certificate on disk that no longer reads: what needs its serial or
   * its thumbprint says how to remove it by hand, the rest goes by name.
   */
  clean(certificate: Certificate | null): TrustResult;
}

/** Why a command failed, in its own words. */
export function failureOf(command: string, run: ExecResult): string {
  if (run.status === null) return `${command} was not found`;
  const said = `${run.stderr}\n${run.stdout}`.trim();
  return said === '' ? `${command} exited with ${run.status}` : said;
}
