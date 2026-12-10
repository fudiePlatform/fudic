/** The trust store of the system the CLI runs on (SDD-90 §4.2). */

import { linuxTrust } from './linux.js';
import { macosTrust } from './macos.js';
import type { TrustContext, TrustStore } from './types.js';
import { windowsTrust } from './windows.js';

export type { Exec, ExecResult, TrustContext, TrustReport, TrustResult, TrustStore } from './types.js';
export { nodeExec } from './types.js';

/** Windows and macOS by their stores; any other system as Linux, by OpenSSL and NSS. */
export function trustStoreFor(platform: NodeJS.Platform, ctx: TrustContext): TrustStore {
  if (platform === 'win32') return windowsTrust(ctx);
  if (platform === 'darwin') return macosTrust(ctx);
  return linuxTrust(ctx);
}
