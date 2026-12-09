/**
 * The development certificate for `localhost` (SDD-90 §3.2, §3.3, §4.1): made with `node:crypto`
 * and the DER of `der.ts`, checked with `X509Certificate` before anything is written, and kept
 * in `~/.fudic/https/` — one per user, for every project, never inside one.
 */

import { X509Certificate, createPrivateKey, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { FUD1600, type FileDiagnostic } from '@fudic/diagnostics';
import {
  bitString,
  boolean,
  explicit,
  implicit,
  integer,
  octetString,
  oid,
  sequence,
  set,
  utcTime,
  utf8String,
} from './der.js';

/** Where the certificate lives under a home folder. */
export interface CertPaths {
  /** `~/.fudic/https`. */
  readonly dir: string;
  readonly crt: string;
  readonly key: string;
  /** `~/.fudic/https/trust`: the copy OpenSSL reads through `SSL_CERT_DIR` (Linux). */
  readonly trust: string;
}

export function certPaths(home: string): CertPaths {
  const dir = join(home, '.fudic', 'https');
  return { dir, crt: join(dir, 'localhost.crt'), key: join(dir, 'localhost.key'), trust: join(dir, 'trust') };
}

/** The certificate as PEM, with its key. */
export interface CertPem {
  readonly cert: string;
  readonly key: string;
}

/** A certificate on disk, read and checked. */
export interface Certificate extends CertPem {
  readonly paths: CertPaths;
  readonly x509: X509Certificate;
  /** The serial number, upper-case hex: what `certutil -verifystore` takes. */
  readonly serial: string;
  /** The SHA-1 thumbprint, upper-case hex without colons: what `certutil` and `security -Z` take. */
  readonly thumbprint: string;
  readonly notAfter: Date;
}

/** The file system the certificate needs; the real one by default, a fake in a test. */
export interface CertFs {
  exists(path: string): boolean;
  read(path: string): string;
  /** Writes `text`; `secret` makes it readable by the user alone. */
  write(path: string, text: string, secret: boolean): void;
  mkdir(path: string): void;
  remove(path: string): void;
  /** The names in a folder; none when it does not exist. */
  list(path: string): readonly string[];
}

export const nodeCertFs: CertFs = {
  exists: (path) => existsSync(path),
  read: (path) => readFileSync(path, 'utf8'),
  write: (path, text, secret) => {
    writeFileSync(path, text, secret ? { mode: 0o600 } : {});
    // `mode` only applies to a file being created: a renewed key keeps it by saying it again.
    if (secret) chmodSync(path, 0o600);
  },
  mkdir: (path) => mkdirSync(path, { recursive: true }),
  remove: (path) => rmSync(path, { recursive: true, force: true }),
  list: (path) => (existsSync(path) ? readdirSync(path) : []),
};

export interface CertDeps {
  readonly home: string;
  readonly now: () => Date;
  readonly fs: CertFs;
  /** Makes a new certificate; `generateCertificate` unless a test needs a broken one. */
  readonly generate?: (now: Date) => CertPem;
}

export function nodeCertDeps(): CertDeps {
  return { home: homedir(), now: () => new Date(), fs: nodeCertFs };
}

const DAY = 24 * 60 * 60 * 1000;

/** A certificate this close to its end is made again (SDD-90 §4.1). */
export const RENEW_BEFORE_DAYS = 30;

export const SUBJECT_CN = 'localhost';
export const SUBJECT_O = 'Fudic development';

const name = (): Uint8Array =>
  sequence(
    set(sequence(oid('2.5.4.3'), utf8String(SUBJECT_CN))),
    set(sequence(oid('2.5.4.10'), utf8String(SUBJECT_O))),
  );

const extension = (id: string, critical: boolean, value: Uint8Array): Uint8Array =>
  sequence(oid(id), ...(critical ? [boolean(true)] : []), octetString(value));

const ECDSA_SHA256 = (): Uint8Array => sequence(oid('1.2.840.10045.4.3.2'));

/** `localhost`, `127.0.0.1` and `::1` (SDD-90 §3.3). */
const ALT_NAMES = (): Uint8Array =>
  sequence(
    implicit(2, new TextEncoder().encode('localhost')),
    implicit(7, Uint8Array.of(127, 0, 0, 1)),
    implicit(7, Uint8Array.of(...new Array<number>(15).fill(0), 1)),
  );

/** A new certificate and its key, valid from `now` for a year (SDD-90 §3.3, §4.1). */
export function generateCertificate(now: Date): CertPem {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const notBefore = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const notAfter = new Date(notBefore);
  notAfter.setUTCFullYear(notAfter.getUTCFullYear() + 1);
  const serial = randomBytes(16);
  // A positive serial of exactly 16 bytes: the first bit off, and never all zeros.
  serial[0] = ((serial[0] as number) & 0x7f) | 0x01;

  const tbs = sequence(
    explicit(0, integer(2)),
    integer(serial),
    ECDSA_SHA256(),
    name(),
    sequence(utcTime(notBefore), utcTime(notAfter)),
    name(),
    publicKey.export({ type: 'spki', format: 'der' }),
    explicit(
      3,
      sequence(
        extension('2.5.29.19', true, sequence()),
        // `digitalSignature`, the first bit: one byte, seven bits unused.
        extension('2.5.29.15', true, bitString(Uint8Array.of(0x80), 7)),
        extension('2.5.29.37', false, sequence(oid('1.3.6.1.5.5.7.3.1'))),
        extension('2.5.29.17', false, ALT_NAMES()),
      ),
    ),
  );
  const signature = sign('sha256', tbs, privateKey);
  const der = sequence(tbs, ECDSA_SHA256(), bitString(signature));
  return { cert: pem('CERTIFICATE', der), key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
}

function pem(label: string, der: Uint8Array): string {
  const base64 = Buffer.from(der).toString('base64');
  return `-----BEGIN ${label}-----\n${base64.replace(/.{64}(?=.)/gu, '$&\n')}\n-----END ${label}-----\n`;
}

/**
 * Why `pem` is not the development certificate this module makes, or `undefined` when it is:
 * its subject, its names, its dates, its own signature and its key (SDD-90 §4.1).
 */
export function certificateProblem(pem: CertPem, now: Date): string | undefined {
  let x509: X509Certificate;
  let key: KeyObject;
  try {
    x509 = new X509Certificate(pem.cert);
    key = createPrivateKey(pem.key);
  } catch (error) {
    return `it does not parse: ${(error as Error).message}`;
  }
  if (!x509.subject.split('\n').includes(`CN=${SUBJECT_CN}`)) return `its subject is ${x509.subject.replace(/\n/gu, ', ')}`;
  const names = (x509.subjectAltName ?? '').split(', ');
  for (const wanted of ['DNS:localhost', 'IP Address:127.0.0.1', 'IP Address:0:0:0:0:0:0:0:1']) {
    if (!names.includes(wanted)) return `its names lack ${wanted}`;
  }
  if (names.length !== 3) return `its names are ${names.join(', ')}`;
  if (new Date(x509.validFrom) > now || new Date(x509.validTo) <= now) return `it is not valid now (${x509.validFrom} to ${x509.validTo})`;
  if (!x509.verify(x509.publicKey)) return 'its signature does not verify';
  if (!x509.checkPrivateKey(key)) return 'its key is not the key of the certificate';
  return undefined;
}

/** What reading or making the certificate came to. */
export type CertResult =
  | { readonly kind: 'ok'; readonly certificate: Certificate; readonly created: boolean }
  | { readonly kind: 'error'; readonly diagnostic: FileDiagnostic };

function loaded(paths: CertPaths, pem: CertPem): Certificate {
  const x509 = new X509Certificate(pem.cert);
  return {
    ...pem,
    paths,
    x509,
    serial: x509.serialNumber.toUpperCase(),
    thumbprint: x509.fingerprint.replace(/:/gu, '').toUpperCase(),
    notAfter: new Date(x509.validTo),
  };
}

/**
 * The certificate on disk: `null` when there is none (either file missing), a `FUD1600` when it
 * cannot be read or is not one this module made.
 */
export function readCertificate(deps: CertDeps): CertResult | null {
  const paths = certPaths(deps.home);
  if (!deps.fs.exists(paths.crt) || !deps.fs.exists(paths.key)) return null;
  let pem: CertPem;
  try {
    pem = { cert: deps.fs.read(paths.crt), key: deps.fs.read(paths.key) };
  } catch (error) {
    return { kind: 'error', diagnostic: FUD1600({ file: paths.crt, reason: (error as Error).message }) };
  }
  // Read as of its own start: an expired one is still the certificate, `ensureCertificate` renews it.
  let x509: X509Certificate;
  try {
    x509 = new X509Certificate(pem.cert);
  } catch (error) {
    return { kind: 'error', diagnostic: FUD1600({ file: paths.crt, reason: `it does not parse: ${(error as Error).message}` }) };
  }
  const problem = certificateProblem(pem, new Date(x509.validFrom));
  if (problem !== undefined) return { kind: 'error', diagnostic: FUD1600({ file: paths.crt, reason: problem }) };
  return { kind: 'ok', certificate: loaded(paths, pem), created: false };
}

/** Whether `certificate` has ended or ends within `RENEW_BEFORE_DAYS` of `now`. */
export const needsRenewal = (certificate: Certificate, now: Date): boolean =>
  certificate.notAfter.getTime() - now.getTime() < RENEW_BEFORE_DAYS * DAY;

/**
 * The certificate, made when there is none or it is about to end (SDD-90 §4.1): what `fudic
 * cert` and `--https` call. A new one is checked before it is written; one that fails is a
 * `FUD1600` and leaves the disk as it was.
 */
export function ensureCertificate(deps: CertDeps): CertResult {
  const now = deps.now();
  const existing = readCertificate(deps);
  if (existing?.kind === 'ok' && !needsRenewal(existing.certificate, now)) return existing;
  const paths = certPaths(deps.home);
  const pem = (deps.generate ?? generateCertificate)(now);
  const problem = certificateProblem(pem, now);
  if (problem !== undefined) return { kind: 'error', diagnostic: FUD1600({ file: paths.crt, reason: `the new certificate failed its check: ${problem}` }) };
  try {
    deps.fs.mkdir(paths.dir);
    deps.fs.write(paths.key, pem.key, true);
    deps.fs.write(paths.crt, pem.cert, false);
  } catch (error) {
    return { kind: 'error', diagnostic: FUD1600({ file: paths.crt, reason: (error as Error).message }) };
  }
  return { kind: 'ok', certificate: loaded(paths, pem), created: true };
}

/** Deletes the certificate's files, the trust copy included (`fudic cert --clean`). */
export function removeCertificate(deps: CertDeps): void {
  deps.fs.remove(certPaths(deps.home).dir);
}
