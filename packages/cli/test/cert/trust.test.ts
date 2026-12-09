/**
 * The trust store of each system (SDD-90 §4.2; tasks 5, 6 and 7): the commands each runs, read
 * through an injected runner, and Firefox's preference read from its profiles. The real commands
 * run in Docker and in the https-cert workflow (§4.2.1).
 */

import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FUD1602, FUD1603 } from '@fudic/diagnostics';
import { nodeCertFs } from '../../src/cert/create.js';
import { nodeCertMachine } from '../../src/cert/machine.js';
import { ENTERPRISE_ROOTS, firefoxLines, firefoxProfiles } from '../../src/cert/trust/firefox.js';
import { nodeExec, trustStoreFor } from '../../src/cert/trust/index.js';
import { NSS_NICKNAME, linuxTrust, subjectHash } from '../../src/cert/trust/linux.js';
import { macosTrust } from '../../src/cert/trust/macos.js';
import { failureOf } from '../../src/cert/trust/types.js';
import { windowsTrust } from '../../src/cert/trust/windows.js';
import { CertMemoryFs, HOME, certificate, context, lines, recordingExec } from './fakes.js';

const CERT = certificate();
const FAILED = { status: 1, stdout: '', stderr: 'CertUtil: The operation was canceled by the user.' };

describe('failureOf', () => {
  it('a command that could not start was not found', () => {
    expect(failureOf('certutil', { status: null, stdout: '', stderr: '' })).toBe('certutil was not found');
  });

  it('what it said, stderr first, trimmed', () => {
    expect(failureOf('security', { status: 1, stdout: 'out\n', stderr: 'err' })).toBe('err\nout');
    expect(failureOf('security', { status: 1, stdout: ' out ', stderr: '' })).toBe('out');
  });

  it('nothing said: its exit code', () => {
    expect(failureOf('security', { status: 48, stdout: ' ', stderr: '\n' })).toBe('security exited with 48');
  });
});

describe('nodeExec', () => {
  it('runs a command without a shell and gives its status and output', () => {
    const run = nodeExec(process.execPath, ['-e', 'process.stdout.write("o"); process.stderr.write("e"); process.exit(3)']);
    expect(run).toEqual({ status: 3, stdout: 'o', stderr: 'e' });
  });

  it('a command that does not exist: status null', () => {
    expect(nodeExec('fudic-no-such-command-90', []).status).toBeNull();
  });
});

describe('Windows (§4.2): the user’s Root store through certutil -user', () => {
  it('criterion 4: --trust runs certutil -user -addstore Root <crt>', () => {
    const exec = recordingExec();
    const result = windowsTrust(context(new CertMemoryFs(), exec)).trust(CERT);
    expect(lines(exec.calls)).toEqual([`certutil -user -addstore Root ${CERT.paths.crt}`]);
    expect(result).toEqual({ lines: ["Windows: trusted in the user's Root store"], diagnostics: [] });
  });

  it('declined or failed: FUD1602 with what certutil said', () => {
    const result = windowsTrust(context(new CertMemoryFs(), recordingExec(() => FAILED))).trust(CERT);
    expect(result.lines).toEqual([]);
    expect(result.diagnostics).toEqual([FUD1602({ reason: FAILED.stderr })]);
  });

  it('no certutil: FUD1602 that says so', () => {
    const result = windowsTrust(context(new CertMemoryFs(), recordingExec(() => ({ status: null })))).trust(CERT);
    expect(result.diagnostics[0]!.message).toContain('certutil was not found');
  });

  it('--check runs certutil -user -verifystore Root <serial>: trusted', () => {
    const exec = recordingExec();
    const report = windowsTrust(context(new CertMemoryFs(), exec)).check(CERT);
    expect(lines(exec.calls)).toEqual([`certutil -user -verifystore Root ${CERT.serial}`]);
    expect(report).toEqual({ trusted: true, lines: ["Windows: trusted in the user's Root store"] });
  });

  it('--check: not in the store says how', () => {
    const report = windowsTrust(context(new CertMemoryFs(), recordingExec(() => ({ status: 1 })))).check(CERT);
    expect(report).toEqual({ trusted: false, lines: ["Windows: not in the user's Root store: run fudic cert --trust"] });
  });

  it('--check: in the store, but a Firefox profile turned the preference off', () => {
    const fs = new CertMemoryFs({ [join('C:/AppData', 'Mozilla', 'Firefox', 'Profiles', 'a.default', 'prefs.js')]: `user_pref("${ENTERPRISE_ROOTS}", false);` });
    const report = windowsTrust(context(fs, recordingExec(), { APPDATA: 'C:/AppData' })).check(CERT);
    expect(report.trusted).toBe(false);
    expect(report.lines).toHaveLength(2);
    expect(report.lines[1]).toContain(ENTERPRISE_ROOTS);
  });

  it('criterion 5: --clean runs certutil -user -delstore Root <serial>, and not finding it is fine', () => {
    const exec = recordingExec(() => ({ status: 1 }));
    const result = windowsTrust(context(new CertMemoryFs(), exec)).clean(CERT);
    expect(lines(exec.calls)).toEqual([`certutil -user -delstore Root ${CERT.serial}`]);
    expect(result).toEqual({ lines: ["Windows: removed from the user's Root store"], diagnostics: [] });
  });
});

describe('macOS (§4.2): the login keychain through security', () => {
  const keychain = join(HOME, 'Library', 'Keychains', 'login.keychain-db');

  it('--trust runs security add-trusted-cert -r trustRoot -k <login keychain> <crt>', () => {
    const exec = recordingExec();
    const result = macosTrust(context(new CertMemoryFs(), exec)).trust(CERT);
    expect(lines(exec.calls)).toEqual([`security add-trusted-cert -r trustRoot -k ${keychain} ${CERT.paths.crt}`]);
    expect(result).toEqual({ lines: ['macOS: trusted in the login keychain'], diagnostics: [] });
  });

  it('a wrong password or a refusal: FUD1602 with what security said', () => {
    const result = macosTrust(context(new CertMemoryFs(), recordingExec(() => ({ status: 1, stderr: 'SecTrustSettingsSetTrustSettings: The authorization was denied' })))).trust(CERT);
    expect(result.diagnostics).toEqual([FUD1602({ reason: 'SecTrustSettingsSetTrustSettings: The authorization was denied' })]);
  });

  it('--check runs security verify-cert -c <crt>', () => {
    const exec = recordingExec();
    expect(macosTrust(context(new CertMemoryFs(), exec)).check(CERT)).toEqual({ trusted: true, lines: ['macOS: trusted in the login keychain'] });
    expect(lines(exec.calls)).toEqual([`security verify-cert -c ${CERT.paths.crt}`]);
  });

  it('--check: not trusted says how', () => {
    expect(macosTrust(context(new CertMemoryFs(), recordingExec(() => ({ status: 1 })))).check(CERT)).toEqual({
      trusted: false,
      lines: ['macOS: not trusted: run fudic cert --trust'],
    });
  });

  it('--check: trusted by the keychain, not by a Firefox profile', () => {
    const profiles = join(HOME, 'Library', 'Application Support', 'Firefox', 'Profiles');
    const fs = new CertMemoryFs({ [join(profiles, 'x.default-release', 'user.js')]: `user_pref("${ENTERPRISE_ROOTS}", false);` });
    const report = macosTrust(context(fs, recordingExec())).check(CERT);
    expect(report.trusted).toBe(false);
    expect(report.lines[1]).toBe(`Firefox (x.default-release): not trusted, it ignores the system's store: set ${ENTERPRISE_ROOTS} to true in about:config`);
  });

  it('--clean drops the trust setting, then the certificate by its thumbprint', () => {
    const exec = recordingExec(() => ({ status: 44 }));
    const result = macosTrust(context(new CertMemoryFs(), exec)).clean(CERT);
    expect(lines(exec.calls)).toEqual([
      `security remove-trusted-cert ${CERT.paths.crt}`,
      `security delete-certificate -Z ${CERT.thumbprint} ${keychain}`,
    ]);
    expect(result).toEqual({ lines: ['macOS: removed from the login keychain'], diagnostics: [] });
  });
});

describe('Firefox on Windows and macOS (§4.2, task 7)', () => {
  const winRoot = join('C:/Users/p/AppData/Roaming', 'Mozilla', 'Firefox', 'Profiles');
  const env = { APPDATA: 'C:/Users/p/AppData/Roaming' };
  const pref = (value: boolean) => `user_pref("${ENTERPRISE_ROOTS}", ${value});\n`;
  const ctxWith = (files: Record<string, string>) => context(new CertMemoryFs(files), recordingExec(), env);

  it('the profiles: APPDATA on Windows, or the home’s AppData when it is not set; Application Support on macOS', () => {
    expect(firefoxProfiles('win32', ctxWith({}))).toBe(winRoot);
    expect(firefoxProfiles('win32', context(new CertMemoryFs(), recordingExec()))).toBe(join(HOME, 'AppData', 'Roaming', 'Mozilla', 'Firefox', 'Profiles'));
    expect(firefoxProfiles('darwin', ctxWith({}))).toBe(join(HOME, 'Library', 'Application Support', 'Firefox', 'Profiles'));
  });

  it('without Firefox: nothing to say', () => {
    expect(firefoxLines('win32', ctxWith({}))).toEqual([]);
  });

  it('the preference absent or true: trusted (its default since Firefox 120)', () => {
    expect(
      firefoxLines('win32', ctxWith({
        [join(winRoot, 'a', 'prefs.js')]: 'user_pref("browser.startup.page", 3);\n',
        [join(winRoot, 'b', 'prefs.js')]: pref(true),
        [join(winRoot, 'c', 'times.json')]: '{}',
      })),
    ).toEqual([]);
  });

  it('the preference false: a line that names it, one per profile', () => {
    const result = firefoxLines('win32', ctxWith({ [join(winRoot, 'a', 'prefs.js')]: pref(false), [join(winRoot, 'b', 'prefs.js')]: pref(false) }));
    expect(result).toEqual([
      `Firefox (a): not trusted, it ignores the system's store: set ${ENTERPRISE_ROOTS} to true in about:config`,
      `Firefox (b): not trusted, it ignores the system's store: set ${ENTERPRISE_ROOTS} to true in about:config`,
    ]);
  });

  it('user.js wins over prefs.js, both ways', () => {
    expect(firefoxLines('win32', ctxWith({ [join(winRoot, 'a', 'prefs.js')]: pref(false), [join(winRoot, 'a', 'user.js')]: pref(true) }))).toEqual([]);
    expect(firefoxLines('win32', ctxWith({ [join(winRoot, 'a', 'prefs.js')]: pref(true), [join(winRoot, 'a', 'user.js')]: pref(false) }))).toHaveLength(1);
  });

  it('a user.js that does not name it leaves prefs.js to say', () => {
    expect(firefoxLines('win32', ctxWith({ [join(winRoot, 'a', 'user.js')]: '// nothing\n', [join(winRoot, 'a', 'prefs.js')]: pref(false) }))).toHaveLength(1);
  });

  it('the last value of a file is the one that counts, with any spacing', () => {
    const text = `user_pref("${ENTERPRISE_ROOTS}", true);\nuser_pref( "${ENTERPRISE_ROOTS}" ,false );\n`;
    expect(firefoxLines('win32', ctxWith({ [join(winRoot, 'a', 'prefs.js')]: text }))).toHaveLength(1);
  });

  it('Fudic never writes Firefox’s configuration', () => {
    const fs = new CertMemoryFs({ [join(winRoot, 'a', 'prefs.js')]: pref(false) });
    const before = new Map(fs.files);
    firefoxLines('win32', context(fs, recordingExec(), env));
    expect(fs.files).toEqual(before);
  });
});

describe('Linux (§4.2, task 6): OpenSSL through SSL_CERT_DIR, NSS through certutil', () => {
  const trustDir = join(HOME, '.fudic', 'https', 'trust');
  const copy = join(trustDir, `${subjectHash()}.0`);
  const chrome = join(HOME, '.pki', 'nssdb');
  const firefox = join(HOME, '.mozilla', 'firefox');
  const snap = join(HOME, 'snap', 'firefox', 'common', '.mozilla', 'firefox');
  const withEnv = { SSL_CERT_DIR: `/etc/ssl/certs:${trustDir}` };

  /** A runner where certutil exists (or not) and `-L` lists `listed`. */
  const certutil = (installed: boolean, listed: Partial<{ status: number; stdout: string }> = { stdout: CERT.cert }) =>
    recordingExec(({ args }) => {
      if (!installed) return { status: null };
      if (args.includes('-L')) return listed;
      return undefined;
    });

  it('the subject hash is what openssl x509 -subject_hash says', () => {
    expect(subjectHash()).toBe('f2640334');
    expect(NSS_NICKNAME).toBe('fudic-localhost');
  });

  describe('--trust', () => {
    it('without certutil: the copy for OpenSSL, the line to add SSL_CERT_DIR, and FUD1603', () => {
      const fs = new CertMemoryFs();
      const exec = certutil(false);
      const result = linuxTrust(context(fs, exec)).trust(CERT);
      expect(fs.files.get(copy)).toBe(CERT.cert);
      expect(fs.secret.has(copy)).toBe(false);
      expect(fs.dirs.has(trustDir)).toBe(true);
      expect(result.lines).toEqual([
        `OpenSSL and curl: trusted once SSL_CERT_DIR includes it; add to your shell profile: export SSL_CERT_DIR="/etc/ssl/certs:${trustDir}"`,
      ]);
      expect(result.diagnostics).toEqual([FUD1603()]);
      expect(lines(exec.calls)).toEqual(['certutil -H']);
    });

    it('SSL_CERT_DIR already includes the folder: it says so', () => {
      const result = linuxTrust(context(new CertMemoryFs(), certutil(false), withEnv)).trust(CERT);
      expect(result.lines[0]).toBe(`OpenSSL and curl: trusted through SSL_CERT_DIR (${trustDir})`);
    });

    it('SSL_CERT_DIR set to something else, or empty: the line keeps it, or falls back to /etc/ssl/certs', () => {
      expect(linuxTrust(context(new CertMemoryFs(), certutil(false), { SSL_CERT_DIR: '/opt/certs' })).trust(CERT).lines[0]).toContain(
        `export SSL_CERT_DIR="/opt/certs:${trustDir}"`,
      );
      expect(linuxTrust(context(new CertMemoryFs(), certutil(false), { SSL_CERT_DIR: '' })).trust(CERT).lines[0]).toContain(
        `export SSL_CERT_DIR="/etc/ssl/certs:${trustDir}"`,
      );
    });

    it('with certutil and no Firefox: makes ~/.pki/nssdb when it is missing, then replaces and adds the certificate', () => {
      const fs = new CertMemoryFs();
      const exec = certutil(true);
      const result = linuxTrust(context(fs, exec, withEnv)).trust(CERT);
      expect(fs.dirs.has(chrome)).toBe(true);
      expect(lines(exec.calls)).toEqual([
        'certutil -H',
        `certutil -d sql:${chrome} -N --empty-password`,
        `certutil -d sql:${chrome} -D -n ${NSS_NICKNAME}`,
        `certutil -d sql:${chrome} -A -t CP,, -n ${NSS_NICKNAME} -i ${CERT.paths.crt}`,
      ]);
      expect(result).toEqual({ lines: [`OpenSSL and curl: trusted through SSL_CERT_DIR (${trustDir})`, `NSS: trusted in ${chrome}`], diagnostics: [] });
    });

    it('an existing ~/.pki/nssdb is not made again', () => {
      const exec = certutil(true);
      linuxTrust(context(new CertMemoryFs({ [join(chrome, 'cert9.db')]: '' }), exec)).trust(CERT);
      expect(lines(exec.calls).some((l) => l.includes('-N'))).toBe(false);
    });

    it('one Firefox profile: added to it too; a profile folder without cert9.db is skipped', () => {
      const fs = new CertMemoryFs({ [join(chrome, 'cert9.db')]: '', [join(firefox, 'a.default', 'cert9.db')]: '', [join(firefox, 'Crash Reports', 'x')]: '' });
      const result = linuxTrust(context(fs, certutil(true), withEnv)).trust(CERT);
      expect(result.lines.slice(1)).toEqual([`NSS: trusted in ${chrome}`, `NSS: trusted in ${join(firefox, 'a.default')}`]);
    });

    it('two Firefox profiles, one of them from the snap', () => {
      const fs = new CertMemoryFs({ [join(chrome, 'cert9.db')]: '', [join(firefox, 'a', 'cert9.db')]: '', [join(snap, 'b', 'cert9.db')]: '' });
      const exec = certutil(true);
      const result = linuxTrust(context(fs, exec, withEnv)).trust(CERT);
      expect(result.lines.slice(1)).toEqual([`NSS: trusted in ${chrome}`, `NSS: trusted in ${join(firefox, 'a')}`, `NSS: trusted in ${join(snap, 'b')}`]);
      expect(lines(exec.calls).filter((l) => l.includes(' -A '))).toHaveLength(3);
    });

    it('a database that refuses: FUD1602 naming it, and the others still go on', () => {
      const fs = new CertMemoryFs({ [join(chrome, 'cert9.db')]: '', [join(firefox, 'a', 'cert9.db')]: '' });
      const exec = recordingExec(({ args }) => (args.includes('-A') && args.includes(`sql:${chrome}`) ? { status: 255, stderr: 'SEC_ERROR_READ_ONLY' } : undefined));
      const result = linuxTrust(context(fs, exec, withEnv)).trust(CERT);
      expect(result.diagnostics).toEqual([FUD1602({ reason: `${chrome}: SEC_ERROR_READ_ONLY` })]);
      expect(result.lines).toContain(`NSS: trusted in ${join(firefox, 'a')}`);
    });
  });

  describe('--check', () => {
    const copied = () => new CertMemoryFs({ [copy]: CERT.cert, [join(chrome, 'cert9.db')]: '' });

    it('no copy: not trusted, says how', () => {
      const report = linuxTrust(context(new CertMemoryFs(), certutil(true), withEnv)).check(CERT);
      expect(report.trusted).toBe(false);
      expect(report.lines[0]).toBe('OpenSSL and curl: not trusted: run fudic cert --trust');
    });

    it('a copy of another certificate (the one before a renewal): not trusted', () => {
      const fs = new CertMemoryFs({ [copy]: certificate().cert });
      expect(linuxTrust(context(fs, certutil(true), withEnv)).check(CERT).lines[0]).toBe('OpenSSL and curl: not trusted: run fudic cert --trust');
    });

    it('the copy, SSL_CERT_DIR and every database: trusted', () => {
      const fs = copied();
      fs.files.set(join(firefox, 'a', 'cert9.db'), '');
      const exec = certutil(true);
      const report = linuxTrust(context(fs, exec, withEnv)).check(CERT);
      expect(report).toEqual({
        trusted: true,
        lines: [`OpenSSL and curl: trusted through SSL_CERT_DIR (${trustDir})`, `NSS: trusted in ${chrome}`, `NSS: trusted in ${join(firefox, 'a')}`],
      });
      expect(lines(exec.calls)).toContain(`certutil -d sql:${chrome} -L -n ${NSS_NICKNAME} -a`);
    });

    it('the PEM certutil lists compares by its body, whatever its line breaks', () => {
      const reflowed = CERT.cert.replace(/\n/gu, '\r\n');
      expect(linuxTrust(context(copied(), certutil(true, { stdout: reflowed }), withEnv)).check(CERT).trusted).toBe(true);
    });

    it('the copy without SSL_CERT_DIR: not trusted, with the line to add it', () => {
      const report = linuxTrust(context(copied(), certutil(true))).check(CERT);
      expect(report.trusted).toBe(false);
      expect(report.lines[0]).toBe(`OpenSSL and curl: SSL_CERT_DIR does not include it: export SSL_CERT_DIR="/etc/ssl/certs:${trustDir}"`);
    });

    it('a database without it, or with another one: not trusted there', () => {
      for (const listed of [{ status: 255, stdout: '' }, { stdout: certificate().cert }]) {
        const report = linuxTrust(context(copied(), certutil(true, listed), withEnv)).check(CERT);
        expect(report.trusted).toBe(false);
        expect(report.lines[1]).toBe(`NSS: not trusted in ${chrome}: run fudic cert --trust`);
      }
    });

    it('without certutil: never trusted, and the line says why', () => {
      const report = linuxTrust(context(copied(), certutil(false), withEnv)).check(CERT);
      expect(report).toEqual({
        trusted: false,
        lines: [`OpenSSL and curl: trusted through SSL_CERT_DIR (${trustDir})`, `Chrome and Firefox: ${FUD1603().message}`],
      });
    });
  });

  describe('--clean', () => {
    it('removes the copy and the certificate from every database', () => {
      const fs = new CertMemoryFs({ [copy]: CERT.cert, [join(chrome, 'cert9.db')]: '', [join(firefox, 'a', 'cert9.db')]: '' });
      const exec = certutil(true);
      const result = linuxTrust(context(fs, exec)).clean(CERT);
      expect(fs.files.has(copy)).toBe(false);
      expect(lines(exec.calls)).toEqual([
        'certutil -H',
        `certutil -d sql:${chrome} -D -n ${NSS_NICKNAME}`,
        `certutil -d sql:${join(firefox, 'a')} -D -n ${NSS_NICKNAME}`,
      ]);
      expect(result).toEqual({
        lines: [`OpenSSL and curl: removed from ${trustDir}`, `NSS: removed from ${chrome}`, `NSS: removed from ${join(firefox, 'a')}`],
        diagnostics: [],
      });
    });

    it('without certutil: only the copy', () => {
      const fs = new CertMemoryFs({ [copy]: CERT.cert });
      const result = linuxTrust(context(fs, certutil(false))).clean(CERT);
      expect(fs.files.size).toBe(0);
      expect(result.lines).toEqual([`OpenSSL and curl: removed from ${trustDir}`]);
    });
  });

  it('criterion 15 in memory: --trust, --check trusted, --clean leaves every place as it was', () => {
    const fs = new CertMemoryFs({ [join(chrome, 'cert9.db')]: '' });
    const stored = new Set<string>();
    const exec = recordingExec(({ args }) => {
      const db = args[1]!;
      if (args.includes('-A')) stored.add(db);
      if (args.includes('-D')) stored.delete(db);
      if (args.includes('-L')) return stored.has(db) ? { stdout: CERT.cert } : { status: 255 };
      return undefined;
    });
    const store = linuxTrust(context(fs, exec, withEnv));
    expect(store.check(CERT).trusted).toBe(false);
    store.trust(CERT);
    expect(store.check(CERT).trusted).toBe(true);
    store.clean(CERT);
    expect(store.check(CERT).trusted).toBe(false);
    expect(stored.size).toBe(0);
    expect(fs.files.has(copy)).toBe(false);
  });
});

describe('trustStoreFor and nodeCertMachine', () => {
  const firstCall = (platform: NodeJS.Platform) => {
    const exec = recordingExec();
    trustStoreFor(platform, context(new CertMemoryFs(), exec)).clean(CERT);
    return exec.calls[0]!.command;
  };

  it('Windows by certutil -user, macOS by security, anything else as Linux', () => {
    expect(firstCall('win32')).toBe('certutil');
    expect(exec0('win32')).toContain('-user');
    expect(firstCall('darwin')).toBe('security');
    expect(firstCall('linux')).toBe('certutil');
    expect(exec0('linux')).toEqual(['-H']);
    expect(exec0('freebsd')).toEqual(['-H']);
  });

  function exec0(platform: NodeJS.Platform): readonly string[] {
    const exec = recordingExec();
    trustStoreFor(platform, context(new CertMemoryFs(), exec)).clean(CERT);
    return exec.calls[0]!.args;
  }

  it('the real machine: the user’s home and disk, and the store of this system (nothing run)', () => {
    const machine = nodeCertMachine();
    expect(machine.cert.home).toBe(homedir());
    expect(machine.cert.fs).toBe(nodeCertFs);
    expect(typeof machine.trust.trust).toBe('function');
    expect(typeof machine.trust.check).toBe('function');
    expect(typeof machine.trust.clean).toBe('function');
  });
});

describe('--clean of a certificate that no longer reads (§4.2)', () => {
  it('Windows: runs nothing, and says how to remove it by hand', () => {
    const exec = recordingExec();
    const result = windowsTrust(context(new CertMemoryFs(), exec)).clean(null);
    expect(exec.calls).toEqual([]);
    expect(result.diagnostics).toEqual([]);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain('certmgr.msc');
  });

  it('macOS: runs nothing, and says how to remove it by hand', () => {
    const exec = recordingExec();
    const result = macosTrust(context(new CertMemoryFs(), exec)).clean(null);
    expect(exec.calls).toEqual([]);
    expect(result.lines[0]).toContain('Keychain Access');
  });

  it('Linux: everything goes by name, as with one that reads', () => {
    const chrome = join(HOME, '.pki', 'nssdb');
    const fs = new CertMemoryFs({ [join(HOME, '.fudic', 'https', 'trust', `${subjectHash()}.0`)]: 'old', [join(chrome, 'cert9.db')]: '' });
    const exec = recordingExec();
    const result = linuxTrust(context(fs, exec)).clean(null);
    expect(lines(exec.calls)).toContain(`certutil -d sql:${chrome} -D -n ${NSS_NICKNAME}`);
    expect(fs.files.has(join(HOME, '.fudic', 'https', 'trust', `${subjectHash()}.0`))).toBe(false);
    expect(result.lines).toHaveLength(2);
  });
});

describe('Windows --check: the user’s store, then the machine’s (the CI trusts as administrator)', () => {
  it('in the user’s store: the machine’s is not asked', () => {
    const exec = recordingExec();
    expect(windowsTrust(context(new CertMemoryFs(), exec)).check(CERT).lines[0]).toBe("Windows: trusted in the user's Root store");
    expect(exec.calls).toHaveLength(1);
  });

  it('only in the machine’s store: trusted, and it says which', () => {
    const exec = recordingExec(({ args }) => (args.includes('-user') ? { status: 1 } : undefined));
    const report = windowsTrust(context(new CertMemoryFs(), exec)).check(CERT);
    expect(lines(exec.calls)).toEqual([`certutil -user -verifystore Root ${CERT.serial}`, `certutil -verifystore Root ${CERT.serial}`]);
    expect(report).toEqual({ trusted: true, lines: ["Windows: trusted in the machine's Root store"] });
  });

  it('in neither: not trusted, both asked', () => {
    const exec = recordingExec(() => ({ status: 1 }));
    expect(windowsTrust(context(new CertMemoryFs(), exec)).check(CERT).trusted).toBe(false);
    expect(exec.calls).toHaveLength(2);
  });

  it('in the machine’s store, but Firefox turned the preference off: not trusted', () => {
    const fs = new CertMemoryFs({ [join('C:/AppData', 'Mozilla', 'Firefox', 'Profiles', 'a', 'prefs.js')]: `user_pref("${ENTERPRISE_ROOTS}", false);` });
    const exec = recordingExec(({ args }) => (args.includes('-user') ? { status: 1 } : undefined));
    expect(windowsTrust(context(fs, exec, { APPDATA: 'C:/AppData' })).check(CERT).trusted).toBe(false);
  });
});
