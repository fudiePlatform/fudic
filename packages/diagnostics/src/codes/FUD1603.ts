import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** On Linux, `certutil` (NSS) is missing, so Chrome and Firefox are not told to trust the certificate (SDD-90). */
export const FUD1603 = (): ProjectDiagnostic =>
  project(
    'FUD1603',
    'info',
    'certutil is not installed, so Chrome and Firefox do not trust the certificate yet (OpenSSL and curl do): ' +
      'install it (sudo apt install libnss3-tools, or nss-tools) and run fudic cert --trust again',
  );
