/**
 * Linux (SDD-90 §4.2), as `dotnet dev-certs https --trust` does it since .NET 9:
 *
 * - OpenSSL (and `curl`): a copy in `~/.fudic/https/trust/`, named by its subject hash as
 *   `openssl rehash` would name it, and `SSL_CERT_DIR` has to include that folder. The hash is
 *   computed here, so no `openssl` binary is needed.
 * - Chrome and Firefox: their NSS databases, `~/.pki/nssdb` and each Firefox profile, through
 *   `certutil`. Without it, `FUD1603`. Unlike .NET, a missing `~/.pki/nssdb` is created, so a
 *   Chrome that has not run yet trusts it on its first run.
 */

import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { FUD1602, FUD1603, type FudDiagnostic } from '@fudic/diagnostics';
import { SUBJECT_CN, SUBJECT_O, certPaths, type Certificate } from '../create.js';
import { concat, oid, sequence, set, utf8String } from '../der.js';
import { failureOf, type TrustContext, type TrustStore } from './types.js';

/** The name the certificate has in each NSS database. */
export const NSS_NICKNAME = 'fudic-localhost';

/**
 * OpenSSL's `X509_NAME_hash` of the certificate's subject: SHA-1 of its canonical RDNs (UTF-8,
 * lower case, no outer SEQUENCE), the first four bytes read little-endian.
 */
export function subjectHash(): string {
  const rdn = (id: string, value: string) => set(sequence(oid(id), utf8String(value.toLowerCase())));
  const digest = createHash('sha1').update(concat([rdn('2.5.4.3', SUBJECT_CN), rdn('2.5.4.10', SUBJECT_O)])).digest();
  return digest.readUInt32LE(0).toString(16).padStart(8, '0');
}

const body = (pem: string): string => pem.replace(/-----[^-]+-----|\s/gu, '');

export function linuxTrust(ctx: TrustContext): TrustStore {
  const trustDir = certPaths(ctx.home).trust;
  const copy = join(trustDir, `${subjectHash()}.0`);
  const chrome = join(ctx.home, '.pki', 'nssdb');
  const certutil = (...args: string[]) => ctx.exec('certutil', args);
  const hasCertutil = () => certutil('-H').status !== null;

  /** `~/.pki/nssdb` and every Firefox profile that has a database. */
  const databases = (): readonly string[] => {
    const firefox = [join(ctx.home, '.mozilla', 'firefox'), join(ctx.home, 'snap', 'firefox', 'common', '.mozilla', 'firefox')].flatMap((root) =>
      ctx.fs.list(root).map((profile) => join(root, profile)).filter((dir) => ctx.fs.exists(join(dir, 'cert9.db'))),
    );
    return [chrome, ...firefox];
  };

  const sslCertDir = (): string | undefined => {
    const current = ctx.env['SSL_CERT_DIR'];
    if (current?.split(':').includes(trustDir)) return undefined;
    return `export SSL_CERT_DIR="${current === undefined || current === '' ? '/etc/ssl/certs' : current}:${trustDir}"`;
  };

  return {
    trust(certificate) {
      ctx.fs.mkdir(trustDir);
      ctx.fs.write(copy, certificate.cert, false);
      const missing = sslCertDir();
      const lines = [
        missing === undefined
          ? `OpenSSL and curl: trusted through SSL_CERT_DIR (${trustDir})`
          : `OpenSSL and curl: trusted once SSL_CERT_DIR includes it; add to your shell profile: ${missing}`,
      ];
      if (!hasCertutil()) return { lines, diagnostics: [FUD1603()] };
      const diagnostics: FudDiagnostic[] = [];
      for (const db of databases()) {
        const sql = `sql:${db}`;
        if (db === chrome && !ctx.fs.exists(join(db, 'cert9.db'))) {
          ctx.fs.mkdir(db);
          certutil('-d', sql, '-N', '--empty-password');
        }
        // A renewed certificate replaces the one before it under the same name.
        certutil('-d', sql, '-D', '-n', NSS_NICKNAME);
        const run = certutil('-d', sql, '-A', '-t', 'CP,,', '-n', NSS_NICKNAME, '-i', certificate.paths.crt);
        if (run.status === 0) lines.push(`NSS: trusted in ${db}`);
        else diagnostics.push(FUD1602({ reason: `${db}: ${failureOf('certutil', run)}` }));
      }
      return { lines, diagnostics };
    },
    check(certificate) {
      const copied = ctx.fs.exists(copy) && body(ctx.fs.read(copy)) === body(certificate.cert);
      const missing = sslCertDir();
      const lines = [
        !copied
          ? 'OpenSSL and curl: not trusted: run fudic cert --trust'
          : missing === undefined
            ? `OpenSSL and curl: trusted through SSL_CERT_DIR (${trustDir})`
            : `OpenSSL and curl: SSL_CERT_DIR does not include it: ${missing}`,
      ];
      let trusted = copied && missing === undefined;
      if (!hasCertutil()) {
        return { trusted: false, lines: [...lines, `Chrome and Firefox: ${FUD1603().message}`] };
      }
      for (const db of databases()) {
        const listed = certutil('-d', `sql:${db}`, '-L', '-n', NSS_NICKNAME, '-a');
        const ok = listed.status === 0 && body(listed.stdout) === body(certificate.cert);
        trusted &&= ok;
        lines.push(ok ? `NSS: trusted in ${db}` : `NSS: not trusted in ${db}: run fudic cert --trust`);
      }
      return { trusted, lines };
    },
    clean() {
      ctx.fs.remove(copy);
      const lines = [`OpenSSL and curl: removed from ${trustDir}`];
      if (hasCertutil()) {
        for (const db of databases()) {
          certutil('-d', `sql:${db}`, '-D', '-n', NSS_NICKNAME);
          lines.push(`NSS: removed from ${db}`);
        }
      }
      return { lines, diagnostics: [] };
    },
  };
}
