/**
 * The development certificate (SDD-90 §3.2, §3.3, §4.1; criteria 1 and 2): made, checked before
 * it is written, read back, renewed when it is about to end, and `FUD1600` when it cannot be.
 */

import { X509Certificate, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RENEW_BEFORE_DAYS,
  certPaths,
  certificateProblem,
  ensureCertificate,
  generateCertificate,
  needsRenewal,
  nodeCertDeps,
  nodeCertFs,
  readCertificate,
  removeCertificate,
  type CertDeps,
  type CertFs,
  type CertPem,
  type Certificate,
} from '../../src/cert/create.js';
import { bitString, boolean, explicit, implicit, integer, octetString, oid, sequence, set, utcTime, utf8String } from '../../src/cert/der.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(Date.UTC(2026, 11, 9, 10, 0, 0));
const later = (days: number): Date => new Date(NOW.getTime() + days * DAY);

// ---------------------------------------------------------------------------------------------
// A certificate made by the test, to break one thing at a time.

interface Build {
  readonly cn?: string;
  /** The subjectAltName entries, already encoded; `null` leaves the extension out. */
  readonly names?: readonly Uint8Array[] | null;
  readonly from?: Date;
  readonly to?: Date;
  /** Signs with this key instead of the certificate's own. */
  readonly signer?: KeyObject;
  /** The key written beside the certificate instead of its own. */
  readonly otherKey?: KeyObject;
}

const dns = (text: string): Uint8Array => implicit(2, new TextEncoder().encode(text));
const ip4 = (...parts: number[]): Uint8Array => implicit(7, Uint8Array.from(parts));
const LOOPBACK6 = implicit(7, Uint8Array.of(...new Array<number>(15).fill(0), 1));
const NAMES = [dns('localhost'), ip4(127, 0, 0, 1), LOOPBACK6];

function build(options: Build = {}): CertPem {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const from = options.from ?? NOW;
  const to = options.to ?? later(365);
  const subject = sequence(set(sequence(oid('2.5.4.3'), utf8String(options.cn ?? 'localhost'))));
  const names = options.names === undefined ? NAMES : options.names;
  const extensions = [
    sequence(oid('2.5.29.19'), boolean(true), octetString(sequence())),
    ...(names === null ? [] : [sequence(oid('2.5.29.17'), octetString(sequence(...names)))]),
  ];
  const algorithm = sequence(oid('1.2.840.10045.4.3.2'));
  const tbs = sequence(
    explicit(0, integer(2)),
    integer(randomBytes(8)),
    algorithm,
    subject,
    sequence(utcTime(from), utcTime(to)),
    subject,
    publicKey.export({ type: 'spki', format: 'der' }),
    explicit(3, sequence(...extensions)),
  );
  const signature = sign('sha256', tbs, options.signer ?? privateKey);
  const der = Buffer.from(sequence(tbs, algorithm, bitString(signature)));
  const body = der.toString('base64').match(/.{1,64}/gu)!.join('\n');
  return {
    cert: `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----\n`,
    key: (options.otherKey ?? privateKey).export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

// ---------------------------------------------------------------------------------------------
// A file system in memory, that can be told to fail.

class MemoryFs implements CertFs {
  readonly files = new Map<string, string>();
  readonly secret = new Set<string>();
  readonly dirs = new Set<string>();
  readonly removed: string[] = [];
  failOn: 'read' | 'write' | 'mkdir' | null = null;

  exists(path: string): boolean {
    return this.files.has(path);
  }

  read(path: string): string {
    if (this.failOn === 'read') throw new Error('EIO: i/o error, read');
    return this.files.get(path)!;
  }

  write(path: string, text: string, secret: boolean): void {
    if (this.failOn === 'write') throw new Error('ENOSPC: no space left on device');
    this.files.set(path, text);
    if (secret) this.secret.add(path);
  }

  mkdir(path: string): void {
    if (this.failOn === 'mkdir') throw new Error('EACCES: permission denied, mkdir');
    this.dirs.add(path);
  }

  remove(path: string): void {
    this.removed.push(path);
    for (const file of [...this.files.keys()]) if (file.startsWith(path)) this.files.delete(file);
  }

  list(path: string): readonly string[] {
    return [...this.files.keys()].filter((file) => file.startsWith(path)).map((file) => file.slice(path.length + 1));
  }
}

const HOME = join('home', 'pedro');
const PATHS = certPaths(HOME);

function memory(overrides: Partial<CertDeps> = {}): CertDeps & { fs: MemoryFs } {
  return { home: HOME, now: () => NOW, fs: new MemoryFs(), ...overrides } as CertDeps & { fs: MemoryFs };
}

function ok(result: ReturnType<typeof ensureCertificate> | null): Certificate {
  expect(result?.kind).toBe('ok');
  return (result as { certificate: Certificate }).certificate;
}

function failed(result: ReturnType<typeof ensureCertificate> | null) {
  expect(result?.kind).toBe('error');
  return (result as { diagnostic: { code: string; message: string; file?: string } }).diagnostic;
}

// ---------------------------------------------------------------------------------------------

describe('certPaths (§3.2)', () => {
  it('~/.fudic/https/localhost.crt and .key, and the trust copy beside them', () => {
    expect(certPaths(HOME)).toEqual({
      dir: join(HOME, '.fudic', 'https'),
      crt: join(HOME, '.fudic', 'https', 'localhost.crt'),
      key: join(HOME, '.fudic', 'https', 'localhost.key'),
      trust: join(HOME, '.fudic', 'https', 'trust'),
    });
  });
});

describe('generateCertificate (§3.3)', () => {
  const pem = generateCertificate(NOW);
  const x509 = new X509Certificate(pem.cert);

  it('subject and issuer CN=localhost, O=Fudic development', () => {
    expect(x509.subject.split('\n')).toEqual(['CN=localhost', 'O=Fudic development']);
    expect(x509.issuer).toBe(x509.subject);
  });

  it('localhost, 127.0.0.1 and ::1', () => {
    const names = x509.subjectAltName!.split(', ');
    expect(names).toHaveLength(3);
    expect(names).toContain('DNS:localhost');
    expect(names).toContain('IP Address:127.0.0.1');
    expect(names.some((n) => /^IP Address:(::1|0:0:0:0:0:0:0:1)$/u.test(n))).toBe(true);
  });

  it('a year from now, to the second', () => {
    expect(new Date(x509.validFrom).getTime()).toBe(NOW.getTime());
    expect(new Date(x509.validTo).getTime()).toBe(Date.UTC(2027, 11, 9, 10, 0, 0));
  });

  it('EC P-256 signed with ECDSA SHA-256, and the signature verifies', () => {
    expect(x509.publicKey.asymmetricKeyType).toBe('ec');
    expect(x509.publicKey.asymmetricKeyDetails?.namedCurve).toBe('prime256v1');
    expect(x509.verify(x509.publicKey)).toBe(true);
  });

  it('CA:false, digitalSignature and serverAuth', () => {
    expect(x509.ca).toBe(false);
    expect(x509.keyUsage).toEqual(['1.3.6.1.5.5.7.3.1']);
    // keyUsage itself is not exposed by X509Certificate: its DER is, as written by der.ts.
    expect(Buffer.from(x509.raw).toString('hex')).toContain('0603551d0f0101ff040403020780');
  });

  it('a positive serial of 16 bytes, different every time', () => {
    expect(x509.serialNumber).toMatch(/^[0-7][0-9A-F]{31}$/iu);
    expect(new X509Certificate(generateCertificate(NOW).cert).serialNumber).not.toBe(x509.serialNumber);
  });

  it('a now with milliseconds starts at its second', () => {
    const odd = new X509Certificate(generateCertificate(new Date(NOW.getTime() + 999)).cert);
    expect(new Date(odd.validFrom).getTime()).toBe(NOW.getTime());
  });

  it('passes its own check', () => {
    expect(certificateProblem(pem, NOW)).toBeUndefined();
  });
});

describe('certificateProblem (§4.1, step 4)', () => {
  it('a certificate made the same way is fine', () => {
    expect(certificateProblem(build(), NOW)).toBeUndefined();
  });

  it('what does not parse, the certificate or the key', () => {
    expect(certificateProblem({ cert: 'nope', key: build().key }, NOW)).toMatch(/^it does not parse: /u);
    expect(certificateProblem({ cert: build().cert, key: 'nope' }, NOW)).toMatch(/^it does not parse: /u);
  });

  it('another subject', () => {
    expect(certificateProblem(build({ cn: 'example.test' }), NOW)).toBe('its subject is CN=example.test');
  });

  it('no names, or one of the two missing', () => {
    expect(certificateProblem(build({ names: null }), NOW)).toBe('its names lack DNS:localhost');
    expect(certificateProblem(build({ names: [ip4(127, 0, 0, 1), LOOPBACK6] }), NOW)).toBe('its names lack DNS:localhost');
    expect(certificateProblem(build({ names: [dns('localhost'), LOOPBACK6] }), NOW)).toBe('its names lack IP Address:127.0.0.1');
  });

  it('::1 missing, or a name more', () => {
    expect(certificateProblem(build({ names: [dns('localhost'), ip4(127, 0, 0, 1)] }), NOW)).toBe('its names lack IP Address:0:0:0:0:0:0:0:1');
    expect(certificateProblem(build({ names: [dns('localhost'), ip4(127, 0, 0, 1), dns('evil.test')] }), NOW)).toBe('its names lack IP Address:0:0:0:0:0:0:0:1');
    expect(certificateProblem(build({ names: [...NAMES, dns('evil.test')] }), NOW)).toBe('its names are DNS:localhost, IP Address:127.0.0.1, IP Address:0:0:0:0:0:0:0:1, DNS:evil.test');
  });

  it('not yet valid, or ended', () => {
    expect(certificateProblem(build({ from: later(1) }), NOW)).toMatch(/^it is not valid now \(/u);
    expect(certificateProblem(build({ from: later(-400), to: later(-1) }), NOW)).toMatch(/^it is not valid now \(/u);
  });

  it('it ends exactly now: not valid', () => {
    expect(certificateProblem(build({ from: later(-10), to: NOW }), NOW)).toMatch(/^it is not valid now/u);
  });

  it('signed by another key', () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    expect(certificateProblem(build({ signer: privateKey }), NOW)).toBe('its signature does not verify');
  });

  it('a key that is not the certificate’s', () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    expect(certificateProblem(build({ otherKey: privateKey }), NOW)).toBe('its key is not the key of the certificate');
  });
});

describe('needsRenewal (§4.1, step 5)', () => {
  const certificate = ok(ensureCertificate(memory()));

  it(`not with more than ${RENEW_BEFORE_DAYS} days left`, () => {
    expect(RENEW_BEFORE_DAYS).toBe(30);
    expect(needsRenewal(certificate, NOW)).toBe(false);
    expect(needsRenewal(certificate, later(365 - 30))).toBe(false);
  });

  it('with less than 30 days left, or ended', () => {
    expect(needsRenewal(certificate, new Date(later(365 - 30).getTime() + 1))).toBe(true);
    expect(needsRenewal(certificate, later(400))).toBe(true);
  });
});

describe('ensureCertificate (criteria 1 and 2)', () => {
  it('criterion 1: makes the key, readable by the user alone, and the certificate, in ~/.fudic/https', () => {
    const deps = memory();
    const result = ensureCertificate(deps);
    const certificate = ok(result);
    expect(result).toMatchObject({ created: true });
    expect(deps.fs.dirs).toEqual(new Set([PATHS.dir]));
    expect(deps.fs.files.get(PATHS.crt)).toBe(certificate.cert);
    expect(deps.fs.files.get(PATHS.key)).toBe(certificate.key);
    expect(deps.fs.secret).toEqual(new Set([PATHS.key]));
    expect(certificate.paths).toEqual(PATHS);
  });

  it('the certificate it gives: serial and thumbprint as certutil and security take them, and its end', () => {
    const certificate = ok(ensureCertificate(memory()));
    expect(certificate.serial).toBe(certificate.x509.serialNumber.toUpperCase());
    expect(certificate.serial).toMatch(/^[0-9A-F]+$/u);
    expect(certificate.thumbprint).toMatch(/^[0-9A-F]{40}$/u);
    expect(certificate.thumbprint).toBe(certificate.x509.fingerprint.replace(/:/gu, ''));
    expect(certificate.notAfter.getTime()).toBe(Date.UTC(2027, 11, 9, 10, 0, 0));
  });

  it('criterion 2: a second call reuses it', () => {
    const deps = memory();
    const first = ok(ensureCertificate(deps));
    const second = ensureCertificate(deps);
    expect(second).toMatchObject({ kind: 'ok', created: false });
    expect(ok(second).serial).toBe(first.serial);
  });

  it('criterion 2: an expired one is made again', () => {
    let now = NOW;
    const deps = memory({ now: () => now });
    const first = ok(ensureCertificate(deps));
    now = later(400);
    const renewed = ensureCertificate(deps);
    expect(renewed).toMatchObject({ kind: 'ok', created: true });
    expect(ok(renewed).serial).not.toBe(first.serial);
    expect(deps.fs.files.get(PATHS.crt)).toBe(ok(renewed).cert);
  });

  it('one with less than 30 days left is made again', () => {
    let now = NOW;
    const deps = memory({ now: () => now });
    const first = ok(ensureCertificate(deps));
    now = later(340);
    expect(ok(ensureCertificate(deps)).serial).not.toBe(first.serial);
  });

  it('one on disk that is not a valid certificate is replaced', () => {
    const deps = memory();
    deps.fs.files.set(PATHS.crt, 'garbage');
    deps.fs.files.set(PATHS.key, 'garbage');
    expect(ensureCertificate(deps)).toMatchObject({ kind: 'ok', created: true });
    expect(deps.fs.files.get(PATHS.crt)).toContain('BEGIN CERTIFICATE');
  });

  it('a new one that fails its check is FUD1600 and nothing is written', () => {
    const deps = memory({ generate: () => build({ cn: 'example.test' }) });
    const diagnostic = failed(ensureCertificate(deps));
    expect(diagnostic.code).toBe('FUD1600');
    expect(diagnostic.file).toBe(PATHS.crt);
    expect(diagnostic.message).toContain('the new certificate failed its check: its subject is CN=example.test');
    expect(deps.fs.files.size).toBe(0);
    expect(deps.fs.dirs.size).toBe(0);
  });

  it('the generator is the one it is given', () => {
    const made = build();
    const deps = memory({ generate: (now) => (expect(now).toBe(NOW), made) });
    expect(ok(ensureCertificate(deps)).cert).toBe(made.cert);
  });

  it.each(['mkdir', 'write'] as const)('a disk that fails on %s is FUD1600 with its reason', (failOn) => {
    const deps = memory();
    deps.fs.failOn = failOn;
    const diagnostic = failed(ensureCertificate(deps));
    expect(diagnostic.code).toBe('FUD1600');
    expect(diagnostic.message).toMatch(failOn === 'mkdir' ? /EACCES/u : /ENOSPC/u);
  });
});

describe('readCertificate', () => {
  it('null when there is none, or when one of the two files is missing', () => {
    const deps = memory();
    expect(readCertificate(deps)).toBeNull();
    const pem = build();
    deps.fs.files.set(PATHS.crt, pem.cert);
    expect(readCertificate(deps)).toBeNull();
    deps.fs.files.delete(PATHS.crt);
    deps.fs.files.set(PATHS.key, pem.key);
    expect(readCertificate(deps)).toBeNull();
  });

  it('the one on disk, not created', () => {
    const deps = memory();
    const pem = build();
    deps.fs.files.set(PATHS.crt, pem.cert);
    deps.fs.files.set(PATHS.key, pem.key);
    const result = readCertificate(deps);
    expect(result).toMatchObject({ kind: 'ok', created: false });
    expect(ok(result).cert).toBe(pem.cert);
  });

  it('an expired one still reads, so ensureCertificate can renew it', () => {
    const deps = memory();
    const pem = build({ from: later(-400), to: later(-35) });
    deps.fs.files.set(PATHS.crt, pem.cert);
    deps.fs.files.set(PATHS.key, pem.key);
    expect(readCertificate(deps)).toMatchObject({ kind: 'ok' });
  });

  it('a file that cannot be read is FUD1600 with the reason', () => {
    const deps = memory();
    deps.fs.files.set(PATHS.crt, 'x');
    deps.fs.files.set(PATHS.key, 'x');
    deps.fs.failOn = 'read';
    const diagnostic = failed(readCertificate(deps));
    expect(diagnostic.code).toBe('FUD1600');
    expect(diagnostic.message).toContain('EIO');
  });

  it('a certificate that does not parse is FUD1600', () => {
    const deps = memory();
    deps.fs.files.set(PATHS.crt, 'garbage');
    deps.fs.files.set(PATHS.key, build().key);
    expect(failed(readCertificate(deps)).message).toContain('it does not parse');
  });

  it('one that is not the development certificate is FUD1600 with what is wrong', () => {
    const deps = memory();
    const pem = build({ cn: 'example.test' });
    deps.fs.files.set(PATHS.crt, pem.cert);
    deps.fs.files.set(PATHS.key, pem.key);
    expect(failed(readCertificate(deps)).message).toContain('its subject is CN=example.test');
  });
});

describe('removeCertificate', () => {
  it('removes the whole folder, the trust copy with it', () => {
    const deps = memory();
    ensureCertificate(deps);
    removeCertificate(deps);
    expect(deps.fs.removed).toEqual([PATHS.dir]);
    expect(deps.fs.files.size).toBe(0);
  });
});

describe('on the real disk (criterion 1)', () => {
  let home: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'fudic-cert-'));
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it('criterion 1: ~/.fudic/https/localhost.crt and .key, read by X509Certificate', () => {
    const deps: CertDeps = { home, now: () => new Date(), fs: nodeCertFs };
    ok(ensureCertificate(deps));
    const paths = certPaths(home);
    const x509 = new X509Certificate(readFileSync(paths.crt));
    expect(x509.subject).toContain('CN=localhost');
    expect(x509.subjectAltName!.split(', ')).toHaveLength(3);
    expect(new Date(x509.validTo).getTime() - new Date(x509.validFrom).getTime()).toBeGreaterThanOrEqual(365 * DAY);
    expect(x509.verify(x509.publicKey)).toBe(true);
    expect(readFileSync(paths.key, 'utf8')).toContain('BEGIN PRIVATE KEY');
  });

  it('criterion 2: a second call does not make another', () => {
    const deps: CertDeps = { home, now: () => new Date(), fs: nodeCertFs };
    const first = ok(ensureCertificate(deps));
    expect(ensureCertificate(deps)).toMatchObject({ kind: 'ok', created: false });
    expect(readFileSync(certPaths(home).crt, 'utf8')).toBe(first.cert);
  });

  it('the key readable by the user alone, also when it is written again', () => {
    const paths = certPaths(home);
    mkdirSync(paths.dir, { recursive: true });
    writeFileSync(paths.key, 'old', { mode: 0o644 });
    nodeCertFs.write(paths.key, 'new', true);
    nodeCertFs.write(paths.crt, 'cert', false);
    expect(readFileSync(paths.key, 'utf8')).toBe('new');
    // Windows has no group or other bits: only the POSIX mode says something there.
    if (process.platform !== 'win32') {
      expect(statSync(paths.key).mode & 0o777).toBe(0o600);
      expect(statSync(paths.crt).mode & 0o077).not.toBe(0);
    }
  });

  it('exists, read, mkdir and remove', () => {
    const dir = join(home, 'a', 'b');
    nodeCertFs.mkdir(dir);
    nodeCertFs.mkdir(dir);
    const file = join(dir, 'f.txt');
    expect(nodeCertFs.exists(file)).toBe(false);
    nodeCertFs.write(file, 'hi', false);
    expect(nodeCertFs.list(dir)).toEqual(['f.txt']);
    expect(nodeCertFs.exists(file)).toBe(true);
    expect(nodeCertFs.read(file)).toBe('hi');
    nodeCertFs.remove(join(home, 'a'));
    expect(existsSync(join(home, 'a'))).toBe(false);
    expect(nodeCertFs.list(join(home, 'a'))).toEqual([]);
    nodeCertFs.remove(join(home, 'a'));
  });

  it('removeCertificate with nodeCertFs deletes ~/.fudic/https', () => {
    const deps: CertDeps = { home, now: () => new Date(), fs: nodeCertFs };
    ensureCertificate(deps);
    removeCertificate(deps);
    expect(existsSync(certPaths(home).dir)).toBe(false);
    expect(existsSync(join(home, '.fudic'))).toBe(true);
  });
});

describe('nodeCertDeps', () => {
  it('the user’s home, the clock and the real disk', () => {
    const deps = nodeCertDeps();
    expect(deps.home).toBe(homedir());
    expect(deps.fs).toBe(nodeCertFs);
    expect(Math.abs(deps.now().getTime() - Date.now())).toBeLessThan(5_000);
    expect(deps).not.toHaveProperty('generate');
  });
});
