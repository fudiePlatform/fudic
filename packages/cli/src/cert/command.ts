/**
 * `fudic cert` (SDD-90 §3.1): the development certificate, as `dotnet dev-certs https` handles
 * its own. Without a flag it makes the certificate when there is none and says where it is and
 * whether it is trusted; each flag does one thing more.
 */

import { join, resolve } from 'node:path';
import { FUD1600, FUD1601, format, type FudDiagnostic } from '@fudic/diagnostics';
import { ensureCertificate, needsRenewal, readCertificate, removeCertificate, certPaths, type Certificate, type CertDeps, type CertPem } from './create.js';
import type { CertMachine } from './machine.js';
import type { TrustResult, TrustStore } from './trust/types.js';

export type CertAction = { readonly kind: 'show' } | { readonly kind: 'trust' } | { readonly kind: 'check' } | { readonly kind: 'clean' } | { readonly kind: 'export'; readonly dir: string };

export interface CertCommandDeps {
  readonly cert: CertDeps;
  readonly trust: TrustStore;
  readonly cwd: string;
  out(text: string): void;
  err(text: string): void;
}

const day = (date: Date): string => date.toISOString().slice(0, 10);

/** The certificate's own line: where it is and until when. */
const where = (certificate: Certificate, created: boolean): string =>
  `${created ? 'Created' : 'Certificate'}  ${certificate.paths.crt} (valid until ${day(certificate.notAfter)})`;

/** Writes `diagnostics` (an error to stderr, the rest to stdout) and says whether any was an error. */
function report(deps: CertCommandDeps, diagnostics: readonly FudDiagnostic[]): boolean {
  let failed = false;
  for (const diagnostic of diagnostics) {
    if (diagnostic.severity === 'error') {
      failed = true;
      deps.err(`${format(diagnostic)}\n`);
    } else deps.out(`${format(diagnostic)}\n`);
  }
  return failed;
}

function lines(deps: CertCommandDeps, text: readonly string[]): void {
  for (const line of text) deps.out(`  ${line}\n`);
}

function done(deps: CertCommandDeps, result: TrustResult): number {
  lines(deps, result.lines);
  return report(deps, result.diagnostics) ? 1 : 0;
}

/** Runs `fudic cert` with `action`; the exit code. */
export function runCert(action: CertAction, deps: CertCommandDeps): number {
  if (action.kind === 'check') return check(deps);
  if (action.kind === 'clean') return clean(deps);

  const made = ensureCertificate(deps.cert);
  if (made.kind === 'error') {
    report(deps, [made.diagnostic]);
    return 1;
  }
  const { certificate, created } = made;
  deps.out(`${where(certificate, created)}\n`);

  if (action.kind === 'trust') return done(deps, deps.trust.trust(certificate));
  if (action.kind === 'export') {
    const dir = resolve(deps.cwd, action.dir);
    try {
      deps.cert.fs.mkdir(dir);
      deps.cert.fs.write(join(dir, 'localhost.crt'), certificate.cert, false);
      deps.cert.fs.write(join(dir, 'localhost.key'), certificate.key, true);
    } catch (error) {
      report(deps, [FUD1600({ file: dir, reason: (error as Error).message })]);
      return 1;
    }
    deps.out(`Exported  ${join(dir, 'localhost.crt')} and localhost.key\n`);
    return 0;
  }
  const status = deps.trust.check(certificate);
  lines(deps, status.lines);
  if (!status.trusted) report(deps, [FUD1601()]);
  return 0;
}

/** `--check`: changes nothing; exit 1 when the certificate is missing, ending or not trusted. */
function check(deps: CertCommandDeps): number {
  const read = readCertificate(deps.cert);
  if (read === null) {
    deps.out(`No development certificate in ${certPaths(deps.cert.home).dir}: run fudic cert\n`);
    return 1;
  }
  if (read.kind === 'error') {
    report(deps, [read.diagnostic]);
    return 1;
  }
  const { certificate } = read;
  deps.out(`${where(certificate, false)}\n`);
  const ending = needsRenewal(certificate, deps.cert.now());
  if (ending) deps.out('  It has ended or ends within 30 days: run fudic cert to make a new one, and trust it again\n');
  const status = deps.trust.check(certificate);
  lines(deps, status.lines);
  return status.trusted && !ending ? 0 : 1;
}

/** `--clean`: out of every trust store, then the files. */
function clean(deps: CertCommandDeps): number {
  const read = readCertificate(deps.cert);
  // One that does not read is still cleaned where it goes by name (SDD-90 §4.2).
  if (read !== null) lines(deps, deps.trust.clean(read.kind === 'ok' ? read.certificate : null).lines);
  removeCertificate(deps.cert);
  deps.out(`Removed  ${certPaths(deps.cert.home).dir}\n`);
  return 0;
}

/**
 * The certificate `--https` serves with (SDD-90 §3.4): made when there is none, as `fudic cert`
 * makes it, and served even when not trusted, with `FUD1601` said once. `null` after a `FUD1600`.
 */
export function certificateForHttps(machine: CertMachine, err: (text: string) => void): CertPem | null {
  const made = ensureCertificate(machine.cert);
  if (made.kind === 'error') {
    err(`${format(made.diagnostic)}\n`);
    return null;
  }
  if (!machine.trust.check(made.certificate).trusted) err(`${format(FUD1601())}\n`);
  return { key: made.certificate.key, cert: made.certificate.cert };
}
