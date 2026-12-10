/**
 * macOS (SDD-90 §4.2): the login keychain, with the trust setting `trustRoot`; `security` asks for
 * the user's password. `--clean` drops the trust setting and then the certificate, as `dotnet
 * dev-certs https --clean` does.
 */

import { join } from 'node:path';
import { FUD1602 } from '@fudic/diagnostics';
import { firefoxLines } from './firefox.js';
import { failureOf, type TrustContext, type TrustStore } from './types.js';

export function macosTrust(ctx: TrustContext): TrustStore {
  const keychain = join(ctx.home, 'Library', 'Keychains', 'login.keychain-db');
  const security = (...args: string[]) => ctx.exec('security', args);
  return {
    trust(certificate) {
      const run = security('add-trusted-cert', '-r', 'trustRoot', '-k', keychain, certificate.paths.crt);
      if (run.status !== 0) return { lines: [], diagnostics: [FUD1602({ reason: failureOf('security', run) })] };
      return { lines: ['macOS: trusted in the login keychain'], diagnostics: [] };
    },
    check(certificate) {
      const trusted = security('verify-cert', '-c', certificate.paths.crt).status === 0;
      const firefox = firefoxLines('darwin', ctx);
      return {
        trusted: trusted && firefox.length === 0,
        lines: [trusted ? 'macOS: trusted in the login keychain' : 'macOS: not trusted: run fudic cert --trust', ...firefox],
      };
    },
    clean(certificate) {
      if (certificate === null) {
        return { lines: ['macOS: the certificate does not read, so its thumbprint is unknown: remove "localhost" (Fudic development) from the login keychain with Keychain Access'], diagnostics: [] };
      }
      // Either may find nothing to remove, and that is the state `--clean` wants.
      security('remove-trusted-cert', certificate.paths.crt);
      security('delete-certificate', '-Z', certificate.thumbprint, keychain);
      return { lines: ['macOS: removed from the login keychain'], diagnostics: [] };
    },
  };
}
