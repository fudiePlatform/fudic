/**
 * The errors of a page in `vite dev` (findings 73 and 85): where the developer reads them — the
 * terminal, Vite's overlay and the page itself — and that each is said once.
 */

import type { Logger, ViteDevServer } from 'vite';
import type { WireDiagnostic } from '@fudic/diagnostics';
import { toPosix } from '@fudic/typecheck/problems';
import type { LiveCheck } from './dev-typecheck.js';

/**
 * What a handler or a `load` threw, in the terminal of `fudic preview` (finding 78): with its
 * stack, as the overlay would show it in dev. The page keeps it to itself.
 */
export function toTerminal(logger: Pick<Logger, 'error'>): (error: unknown) => void {
  return (error) => logger.error(error instanceof Error ? (error.stack ?? error.message) : String(error), { timestamp: true });
}

/**
 * An error of the app's own code, in Vite's overlay — while the page still answers with its
 * status (SDD-56 §4.8): the overlay is for the developer, the error page for the visitor.
 */
export function toOverlay(server: ViteDevServer, error: unknown): void {
  if (error instanceof Error) server.ssrFixStacktrace(error);
  const err = overlayError(error);
  // And to the terminal (finding 73): a page that fails while it renders said nothing there. A
  // compile error is not repeated: Vite already wrote it when the module failed to load.
  if (!isCompileError(error) && !written.has(error as object)) {
    server.config.logger.error(err.stack === '' ? err.message : err.stack, { timestamp: true });
  }
  server.ws.send({ type: 'error', err });
}

/**
 * The overlay inside the page itself (finding 73): the message `toOverlay` sends reaches nobody
 * when it goes out before the page's client connects, which is the case of the page that failed.
 * Vite's own error middleware shows it the same way.
 */
export function overlayHtml(server: ViteDevServer, error: unknown): string {
  // A server built by hand may have no base: the root's, as Vite's own default.
  const base = (server.config.base as string | undefined) ?? '/';
  const client = `${base.replace(/\/?$/u, '/')}@vite/client`;
  const err = JSON.stringify(overlayError(error)).replace(/</gu, '\\u003c');
  return `<script type="module">import { ErrorOverlay } from ${JSON.stringify(client)}; document.body.appendChild(new ErrorOverlay(${err}));</script>`;
}

function overlayError(error: unknown): { readonly message: string; readonly stack: string } {
  if (!(error instanceof Error)) return { message: String(error), stack: '' };
  // A compile error's stack is the plugin's own frames: the message already says where it is.
  return { message: error.message, stack: isCompileError(error) ? '' : (error.stack ?? '') };
}

/** The errors Vite already wrote, when a module failed to load: `toOverlay` does not repeat them. */
const written = new WeakSet<object>();

/** The errors `prepare` threw for a page the live check refuses. */
export const refused = new WeakSet<Error>();

/**
 * One fact, one voice (finding 85): a compile error that Vite writes when a page's module fails to
 * load waits for the live check, and is written only if the check did not say it. The first
 * request comes before the first check ends — `fudic dev` asks for the page to know it is up.
 */
export function oneVoice(server: ViteDevServer, live: LiveCheck): void {
  const logger = server.config.logger;
  const write = logger.error.bind(logger);
  logger.error = (message, options) => {
    const error = options?.error as { readonly fudic?: { readonly diagnostics: readonly WireDiagnostic[] } } | undefined;
    // A page the live check refused goes to Vite's overlay through `next`, which writes it
    // again: the check already did, at this very place.
    if (error !== undefined && refused.has(error as Error)) return;
    if (error?.fudic === undefined) {
      if (typeof error === 'object' && error !== null) written.add(error);
      write(message, options);
      return;
    }
    const said = error.fudic.diagnostics;
    void live.current().then((report) => {
      const told = said.every((d) =>
        report.problems.some((p) => p.code === d.code && p.message === d.message && (d.file === null || toPosix(p.file).endsWith(`/${d.file}`))),
      );
      if (!told) write(message, options);
    });
  };
}

/** An error of `fudic` over the author's source, as `BuildReporter` throws it. */
function isCompileError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'fudic' in error;
}

