/**
 * `fudic cert` (SDD-90 §3.1, task 8; criteria 3, 5 and 6): what each option does and prints, with
 * the disk in memory and the trust store faked, and the command line that reaches it.
 */

import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FUD1602, FUD1603, format } from '@fudic/diagnostics';
import { parseArgs } from '../../src/args.js';
import { certificateForHttps, runCert, type CertAction } from '../../src/cert/command.js';
import { certPaths, generateCertificate, type CertDeps, type Certificate } from '../../src/cert/create.js';
import type { CertMachine } from '../../src/cert/machine.js';
import type { TrustReport, TrustResult, TrustStore } from '../../src/cert/trust/types.js';
import { run } from '../../src/run.js';
import { MemoryFs, RecordingRunner, captureStreams } from '../helpers.js';
import { CertMemoryFs, HOME } from './fakes.js';

const NOW = new Date(Date.UTC(2026, 11, 9, 10, 0, 0));
const PATHS = certPaths(HOME);
const CWD = resolve('/work/site');

/** A trust store that answers what it is told and records what it was asked. */
function fakeTrust(report: TrustReport = { trusted: true, lines: ['System: trusted'] }, result: TrustResult = { lines: ['System: done'], diagnostics: [] }) {
  const asked: { what: 'trust' | 'check' | 'clean'; serial: string | null }[] = [];
  const store: TrustStore = {
    trust: (c: Certificate) => (asked.push({ what: 'trust', serial: c.serial }), result),
    check: (c: Certificate) => (asked.push({ what: 'check', serial: c.serial }), report),
    clean: (c: Certificate | null) => (asked.push({ what: 'clean', serial: c?.serial ?? null }), result),
  };
  return { store, asked };
}

interface Setup {
  readonly fs?: CertMemoryFs;
  readonly now?: () => Date;
  readonly trust?: ReturnType<typeof fakeTrust>;
  readonly generate?: CertDeps['generate'];
}

function setup(options: Setup = {}) {
  const fs = options.fs ?? new CertMemoryFs();
  const trust = options.trust ?? fakeTrust();
  let out = '';
  let err = '';
  const cert: CertDeps = { home: HOME, now: options.now ?? (() => NOW), fs, ...(options.generate === undefined ? {} : { generate: options.generate }) };
  const deps = { cert, trust: trust.store, cwd: CWD, out: (t: string) => void (out += t), err: (t: string) => void (err += t) };
  return { fs, trust, deps, cert, run: (action: CertAction) => runCert(action, deps), out: () => out, err: () => err };
}

describe('fudic cert', () => {
  it('makes the certificate, says where it is, until when, and that it is trusted', () => {
    const s = setup();
    expect(s.run({ kind: 'show' })).toBe(0);
    expect(s.fs.files.has(PATHS.crt)).toBe(true);
    expect(s.out()).toBe(`Created  ${PATHS.crt} (valid until 2027-12-09)\n  System: trusted\n`);
    expect(s.err()).toBe('');
  });

  it('a second time it says Certificate, not Created, and makes nothing new', () => {
    const s = setup();
    s.run({ kind: 'show' });
    const crt = s.fs.files.get(PATHS.crt);
    s.run({ kind: 'show' });
    expect(s.out()).toContain(`\nCertificate  ${PATHS.crt} (valid until 2027-12-09)\n`);
    expect(s.fs.files.get(PATHS.crt)).toBe(crt);
  });

  it('not trusted: the lines, then FUD1601 on stdout, and still exit 0', () => {
    const s = setup({ trust: fakeTrust({ trusted: false, lines: ['System: not trusted'] }) });
    expect(s.run({ kind: 'show' })).toBe(0);
    expect(s.out()).toContain('  System: not trusted\n');
    expect(s.out()).toContain('FUD1601');
    expect(s.out()).toContain('fudic cert --trust');
    expect(s.err()).toBe('');
  });

  it('the certificate cannot be made: FUD1600 on stderr, exit 1, and the store is not asked', () => {
    const s = setup();
    s.fs.failOn = 'write';
    expect(s.run({ kind: 'show' })).toBe(1);
    expect(s.err()).toContain('FUD1600');
    expect(s.out()).toBe('');
    expect(s.trust.asked).toEqual([]);
  });
});

describe('fudic cert --trust', () => {
  it('makes it if needed and gives it to the store', () => {
    const s = setup();
    expect(s.run({ kind: 'trust' })).toBe(0);
    expect(s.trust.asked.map((a) => a.what)).toEqual(['trust']);
    expect(s.out()).toBe(`Created  ${PATHS.crt} (valid until 2027-12-09)\n  System: done\n`);
  });

  it('FUD1602: on stderr, exit 1', () => {
    const s = setup({ trust: fakeTrust(undefined, { lines: [], diagnostics: [FUD1602({ reason: 'canceled by the user' })] }) });
    expect(s.run({ kind: 'trust' })).toBe(1);
    expect(s.err()).toBe(`${format(FUD1602({ reason: 'canceled by the user' }))}\n`);
  });

  it('FUD1603 is information: on stdout, exit 0', () => {
    const s = setup({ trust: fakeTrust(undefined, { lines: ['OpenSSL: trusted'], diagnostics: [FUD1603()] }) });
    expect(s.run({ kind: 'trust' })).toBe(0);
    expect(s.out()).toContain('  OpenSSL: trusted\n');
    expect(s.out()).toContain(`${format(FUD1603())}\n`);
    expect(s.err()).toBe('');
  });

  it('the certificate cannot be made: exit 1, nothing trusted', () => {
    const s = setup();
    s.fs.failOn = 'mkdir';
    expect(s.run({ kind: 'trust' })).toBe(1);
    expect(s.trust.asked).toEqual([]);
  });
});

describe('fudic cert --check (criterion 3)', () => {
  it('criterion 3: no certificate, exit 1, and it does not make one', () => {
    const s = setup();
    expect(s.run({ kind: 'check' })).toBe(1);
    expect(s.out()).toBe(`No development certificate in ${PATHS.dir}: run fudic cert\n`);
    expect(s.fs.files.size).toBe(0);
    expect(s.trust.asked).toEqual([]);
  });

  it('criterion 3: a certificate and trust, exit 0', () => {
    const s = setup();
    s.run({ kind: 'show' });
    const before = s.out();
    expect(s.run({ kind: 'check' })).toBe(0);
    expect(s.out().slice(before.length)).toBe(`Certificate  ${PATHS.crt} (valid until 2027-12-09)\n  System: trusted\n`);
  });

  it('criterion 3: a certificate without trust, exit 1', () => {
    const s = setup({ trust: fakeTrust({ trusted: false, lines: ['System: not trusted'] }) });
    s.run({ kind: 'show' });
    expect(s.run({ kind: 'check' })).toBe(1);
  });

  it('one that has ended or ends within 30 days: exit 1, says to make a new one and trust it again, changes nothing', () => {
    let now = NOW;
    const s = setup({ now: () => now });
    s.run({ kind: 'show' });
    const crt = s.fs.files.get(PATHS.crt);
    now = new Date(NOW.getTime() + 340 * 24 * 60 * 60 * 1000);
    expect(s.run({ kind: 'check' })).toBe(1);
    expect(s.out()).toContain('  It has ended or ends within 30 days: run fudic cert to make a new one, and trust it again\n');
    expect(s.fs.files.get(PATHS.crt)).toBe(crt);
  });

  it('one that cannot be read: FUD1600, exit 1', () => {
    const s = setup({ fs: new CertMemoryFs({ [PATHS.crt]: 'garbage', [PATHS.key]: 'garbage' }) });
    expect(s.run({ kind: 'check' })).toBe(1);
    expect(s.err()).toContain('FUD1600');
  });
});

describe('fudic cert --clean (criterion 5)', () => {
  it('criterion 5: out of the store, then the files', () => {
    const s = setup();
    s.run({ kind: 'trust' });
    const serial = s.trust.asked[0]!.serial;
    expect(s.run({ kind: 'clean' })).toBe(0);
    expect(s.trust.asked.at(-1)).toEqual({ what: 'clean', serial });
    expect(s.fs.files.size).toBe(0);
    expect(s.fs.removed).toEqual([PATHS.dir]);
    expect(s.out()).toContain(`  System: done\nRemoved  ${PATHS.dir}\n`);
  });

  it('no certificate: nothing to take out of the store, still exit 0', () => {
    const s = setup();
    expect(s.run({ kind: 'clean' })).toBe(0);
    expect(s.trust.asked).toEqual([]);
    expect(s.out()).toBe(`Removed  ${PATHS.dir}\n`);
  });

  it('a certificate that does not read: the store is still asked, with no certificate, and the files go', () => {
    const s = setup({ fs: new CertMemoryFs({ [PATHS.crt]: 'garbage', [PATHS.key]: 'garbage' }) });
    expect(s.run({ kind: 'clean' })).toBe(0);
    expect(s.trust.asked).toEqual([{ what: 'clean', serial: null }]);
    expect(s.fs.files.size).toBe(0);
  });
});

describe('fudic cert --export (criterion 6)', () => {
  it('criterion 6: localhost.crt and localhost.key in the folder, relative to where it runs; the key kept secret', () => {
    const s = setup();
    expect(s.run({ kind: 'export', dir: './certs' })).toBe(0);
    const dir = join(CWD, 'certs');
    expect(s.fs.dirs.has(dir)).toBe(true);
    expect(s.fs.files.get(join(dir, 'localhost.crt'))).toBe(s.fs.files.get(PATHS.crt));
    expect(s.fs.files.get(join(dir, 'localhost.key'))).toBe(s.fs.files.get(PATHS.key));
    expect(s.fs.secret.has(join(dir, 'localhost.key'))).toBe(true);
    expect(s.fs.secret.has(join(dir, 'localhost.crt'))).toBe(false);
    expect(s.out()).toContain(`Exported  ${join(dir, 'localhost.crt')} and localhost.key\n`);
    expect(s.trust.asked).toEqual([]);
  });

  it('an absolute folder is taken as it is', () => {
    const s = setup();
    const dir = resolve('/elsewhere/certs');
    s.run({ kind: 'export', dir });
    expect(s.fs.files.has(join(dir, 'localhost.crt'))).toBe(true);
  });

  it('a folder that cannot be written: the reason on stderr, exit 1', () => {
    const fs = new CertMemoryFs();
    const s = setup({ fs });
    s.run({ kind: 'show' });
    fs.failOn = 'mkdir';
    expect(s.run({ kind: 'export', dir: 'certs' })).toBe(1);
    expect(s.err()).toContain('FUD1600');
    expect(s.err()).toContain('EACCES');
    expect(s.err()).toContain(join(CWD, 'certs').replace(/\\/gu, '/'));
  });

  it('the certificate cannot be made: exit 1, nothing exported', () => {
    const s = setup({ generate: () => ({ ...generateCertificate(NOW), cert: 'broken' }) });
    expect(s.run({ kind: 'export', dir: 'certs' })).toBe(1);
    expect(s.fs.files.size).toBe(0);
  });
});

describe('the command line', () => {
  const cert = (argv: string[]) => parseArgs(['cert', ...argv]);

  it.each([
    [[], { kind: 'show' }],
    [['--trust'], { kind: 'trust' }],
    [['--check'], { kind: 'check' }],
    [['--clean'], { kind: 'clean' }],
    [['--export', './certs'], { kind: 'export', dir: './certs' }],
    [['--export=out'], { kind: 'export', dir: 'out' }],
  ] as const)('fudic cert %j', (argv, action) => {
    expect(cert([...argv])).toMatchObject({ kind: 'cert', action });
  });

  it('two options at once: a usage error that says one at a time', () => {
    const parsed = cert(['--trust', '--check']);
    expect(parsed.kind).toBe('error');
    expect(parsed).toMatchObject({ topic: 'cert', hints: ['one at a time: --trust, --check, --clean or --export <folder>'] });
  });

  it('an argument: a usage error', () => {
    expect(cert(['localhost'])).toMatchObject({ kind: 'error', topic: 'cert' });
  });

  it('an unknown option: a usage error naming what it takes', () => {
    const parsed = cert(['--port', '1']);
    expect(parsed).toMatchObject({ kind: 'error', topic: 'cert' });
  });

  it('--export without a folder: a usage error', () => {
    expect(cert(['--export']).kind).toBe('error');
  });

  it('fudic cert --help is its own help', () => {
    expect(parseArgs(['cert', '--help'])).toEqual({ kind: 'help', topic: 'cert' });
  });

  it('run: fudic cert --check through the machine it is given, with the exit code', async () => {
    const fs = new MemoryFs({}, CWD);
    const capture = captureStreams();
    const trust = fakeTrust();
    const machine: CertMachine = { cert: { home: HOME, now: () => NOW, fs: new CertMemoryFs() }, trust: trust.store };
    const deps = { readIo: fs, writeIo: fs, runner: new RecordingRunner({}), streams: capture.streams, cert: machine };
    expect(await run(['cert', '--check'], deps)).toBe(1);
    expect(capture.stdout()).toContain('No development certificate');
    expect(await run(['cert'], deps)).toBe(0);
    expect(await run(['cert', '--check'], deps)).toBe(0);
    expect(await run(['cert', '--export', 'certs', '--cwd', CWD], deps)).toBe(0);
    expect((machine.cert.fs as CertMemoryFs).files.has(join(CWD, 'certs', 'localhost.crt'))).toBe(true);
  });

  it('run: without a machine, the real one (only its help is asked here)', async () => {
    const capture = captureStreams();
    const fs = new MemoryFs({}, CWD);
    expect(await run(['cert', '--help'], { readIo: fs, writeIo: fs, runner: new RecordingRunner({}), streams: capture.streams })).toBe(0);
    expect(capture.stdout()).toContain('fudic cert --export ./certs');
  });
});

describe('the certificate --https serves with (§3.4; criterion 14)', () => {
  const machine = (trusted: boolean, fs = new CertMemoryFs()): CertMachine => ({
    cert: { home: HOME, now: () => NOW, fs },
    trust: fakeTrust({ trusted, lines: [] }).store,
  });

  it('none yet: made, as fudic cert makes it, and given as PEM', () => {
    const m = machine(true);
    let err = '';
    const pem = certificateForHttps(m, (t) => void (err += t));
    const fs = m.cert.fs as CertMemoryFs;
    expect(pem).toEqual({ key: fs.files.get(PATHS.key), cert: fs.files.get(PATHS.crt) });
    expect(err).toBe('');
  });

  it('criterion 14: not trusted, it is still given, and FUD1601 goes to stderr', () => {
    let err = '';
    expect(certificateForHttps(machine(false), (t) => void (err += t))).not.toBeNull();
    expect(err).toContain('FUD1601');
    expect(err).toContain('fudic cert --trust');
  });

  it('it cannot be made: FUD1600 on stderr and null', () => {
    const fs = new CertMemoryFs();
    fs.failOn = 'write';
    let err = '';
    expect(certificateForHttps(machine(true, fs), (t) => void (err += t))).toBeNull();
    expect(err).toContain('FUD1600');
  });
});
