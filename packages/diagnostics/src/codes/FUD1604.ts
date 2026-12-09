import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** A request carries proxy headers and `serve.trustProxy` is off (SDD-90). */
export const FUD1604 = (): ProjectDiagnostic =>
  project(
    'FUD1604',
    'warning',
    'Requests carry proxy headers but serve.trustProxy is off: the app sees plain HTTP and sends no HSTS. ' +
      'If a proxy that terminates TLS sits in front, turn serve.trustProxy on; if not, ignore this: ' +
      'turning it on would let any client fake the protocol and host',
  );
