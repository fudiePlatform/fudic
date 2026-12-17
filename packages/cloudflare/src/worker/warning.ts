import { FUD1604, type FudDiagnostic } from '@fudic/diagnostics';

/** Proxy headers while `trustProxy` is off. */
const PROXY_HEADERS = FUD1604().code;

/**
 * What the Worker does with a server's warning: says it, except the proxy headers' — in a Worker
 * `request.url` is already the public one, so they say nothing new.
 */
export function workerWarning(diagnostic: FudDiagnostic): void {
  if (diagnostic.code !== PROXY_HEADERS) console.warn(`${diagnostic.code}: ${diagnostic.message}`);
}
