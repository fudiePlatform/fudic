/** Fakes for the certificate's tests: a disk in memory and a command runner that records. */

import { join } from 'node:path';
import { certPaths, generateCertificate, type CertFs, type Certificate } from '../../src/cert/create.js';
import { X509Certificate } from 'node:crypto';
import type { Exec, ExecResult, TrustContext } from '../../src/cert/trust/types.js';

/** A disk in memory: files by path, folders by path; `list` gives the names right under one. */
export class CertMemoryFs implements CertFs {
  readonly files = new Map<string, string>();
  readonly secret = new Set<string>();
  readonly dirs = new Set<string>();
  readonly removed: string[] = [];
  failOn: 'read' | 'write' | 'mkdir' | null = null;

  constructor(files: Readonly<Record<string, string>> = {}) {
    for (const [path, text] of Object.entries(files)) this.files.set(path, text);
  }

  exists(path: string): boolean {
    return this.files.has(path) || this.dirs.has(path);
  }

  read(path: string): string {
    if (this.failOn === 'read') throw new Error('EIO: i/o error, read');
    const text = this.files.get(path);
    if (text === undefined) throw new Error(`ENOENT: ${path}`);
    return text;
  }

  write(path: string, text: string, secret: boolean): void {
    if (this.failOn === 'write') throw new Error('ENOSPC: no space left on device');
    this.files.set(path, text);
    if (secret) this.secret.add(path);
    else this.secret.delete(path);
  }

  mkdir(path: string): void {
    if (this.failOn === 'mkdir') throw new Error('EACCES: permission denied, mkdir');
    this.dirs.add(path);
  }

  remove(path: string): void {
    this.removed.push(path);
    const under = (p: string) => p === path || p.startsWith(`${path}/`) || p.startsWith(`${path}\\`);
    for (const file of [...this.files.keys()]) if (under(file)) this.files.delete(file);
    for (const dir of [...this.dirs]) if (under(dir)) this.dirs.delete(dir);
  }

  list(path: string): readonly string[] {
    const names = new Set<string>();
    for (const p of [...this.files.keys(), ...this.dirs]) {
      if (p.length > path.length + 1 && (p.startsWith(`${path}/`) || p.startsWith(`${path}\\`))) {
        names.add(p.slice(path.length + 1).split(/[\\/]/u)[0]!);
      }
    }
    return [...names].sort();
  }
}

export interface Call {
  readonly command: string;
  readonly args: readonly string[];
}

/** A runner that records every call and answers with `answer`, or status 0 and nothing said. */
export function recordingExec(answer: (call: Call) => Partial<ExecResult> | undefined = () => undefined): Exec & { calls: Call[] } {
  const calls: Call[] = [];
  const exec = ((command: string, args: readonly string[]) => {
    const call = { command, args: [...args] };
    calls.push(call);
    return { status: 0, stdout: '', stderr: '', ...answer(call) };
  }) as Exec & { calls: Call[] };
  exec.calls = calls;
  return exec;
}

/** The calls as command lines, to compare at a glance. */
export const lines = (calls: readonly Call[]): string[] => calls.map((c) => [c.command, ...c.args].join(' '));

export const HOME = join('/home', 'pedro');

export function context(fs: CertMemoryFs, exec: Exec, env: Record<string, string | undefined> = {}, home = HOME): TrustContext {
  return { home, fs, exec, env };
}

/** A real certificate under `home`, without touching a disk. */
export function certificate(home = HOME): Certificate {
  const pem = generateCertificate(new Date(Date.UTC(2026, 11, 9)));
  const x509 = new X509Certificate(pem.cert);
  return {
    ...pem,
    paths: certPaths(home),
    x509,
    serial: x509.serialNumber.toUpperCase(),
    thumbprint: x509.fingerprint.replace(/:/gu, '').toUpperCase(),
    notAfter: new Date(x509.validTo),
  };
}
