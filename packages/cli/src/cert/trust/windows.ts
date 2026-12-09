/**
 * Windows (SDD-90 §4.2): the user's `Root` store, which needs no administrator and where Windows
 * asks the user to confirm — what `dotnet dev-certs https --trust` does with `X509Store(Root,
 * CurrentUser)`, here through `certutil -user`.
 */

import { FUD1602 } from '@fudic/diagnostics';
import { firefoxLines } from './firefox.js';
import { failureOf, type TrustContext, type TrustStore } from './types.js';

export function windowsTrust(ctx: TrustContext): TrustStore {
  const certutil = (...args: string[]) => ctx.exec('certutil', ['-user', ...args]);
  return {
    trust(certificate) {
      const run = certutil('-addstore', 'Root', certificate.paths.crt);
      if (run.status !== 0) return { lines: [], diagnostics: [FUD1602({ reason: failureOf('certutil', run) })] };
      return { lines: ["Windows: trusted in the user's Root store"], diagnostics: [] };
    },
    check(certificate) {
      // The user's store, where `--trust` puts it; or the machine's, where an administrator may
      // have (the workflow of SDD-90 §4.2.1 does): either way, Windows trusts it.
      const user = certutil('-verifystore', 'Root', certificate.serial).status === 0;
      const machine = !user && ctx.exec('certutil', ['-verifystore', 'Root', certificate.serial]).status === 0;
      const firefox = firefoxLines('win32', ctx);
      const store = user
        ? "Windows: trusted in the user's Root store"
        : machine
          ? "Windows: trusted in the machine's Root store"
          : "Windows: not in the user's Root store: run fudic cert --trust";
      return { trusted: (user || machine) && firefox.length === 0, lines: [store, ...firefox] };
    },
    clean(certificate) {
      if (certificate === null) {
        return { lines: ["Windows: the certificate does not read, so its serial is unknown: remove \"localhost\" (Fudic development) from the user's Trusted Root store with certmgr.msc"], diagnostics: [] };
      }
      // Not there is as good as removed.
      certutil('-delstore', 'Root', certificate.serial);
      return { lines: ["Windows: removed from the user's Root store"], diagnostics: [] };
    },
  };
}
