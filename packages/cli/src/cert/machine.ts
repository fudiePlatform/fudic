/** The certificate's files and the system's trust store, as the CLI uses them; a test passes fakes. */

import { nodeCertDeps, type CertDeps } from './create.js';
import { nodeExec, trustStoreFor, type TrustStore } from './trust/index.js';

export interface CertMachine {
  readonly cert: CertDeps;
  readonly trust: TrustStore;
}

export function nodeCertMachine(): CertMachine {
  const cert = nodeCertDeps();
  return { cert, trust: trustStoreFor(process.platform, { home: cert.home, fs: cert.fs, exec: nodeExec, env: process.env }) };
}
