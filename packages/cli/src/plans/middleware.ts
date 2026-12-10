/**
 * `fudic g middleware <name>` (CLI-12): its declaration in `src/middlewares/<name>.fudapi`, and an
 * implementation of each half it declares that lets the call go on — the server half in the
 * project's server folder, the client half in its browser folder. Without `--client` nor
 * `--server`, the server half: the one that can refuse a call.
 */

import { joinPosix } from '../paths.js';
import { renderTemplate } from '../templates.js';
import { nodeReadIo, type ReadIo } from '../io.js';
import type { MiddlewareOptions, Plan } from '../types.js';
import { camel, declaredFile, declaredId, planDeclared, type DeclaredFile } from './declared.js';

/** Where a middleware is declared, inside `src/`, by convention. */
const FOLDER = 'middlewares';

export function planMiddleware(name: string, opts: MiddlewareOptions, io: ReadIo = nodeReadIo()): Promise<Plan> {
  const halves = opts.client || opts.server ? { client: opts.client, server: opts.server } : { client: false, server: true };
  return planDeclared('middleware', name, FOLDER, opts, io, (target) => {
    const symbol = camel(name);
    const id = declaredId(FOLDER, name);
    const half = (side: 'client' | 'server', dir: string): DeclaredFile => ({
      path: joinPosix(dir, FOLDER, `${name}.ts`),
      contents: renderTemplate(`middleware/${side}.ts.tmpl`, { symbol, id, name }),
      what: side === 'server' ? 'the server half: around the handler, it can refuse the call' : 'the client half: around the request, in the browser',
    });
    const lines = [...(halves.client ? ['  client'] : []), ...(halves.server ? ['  server'] : [])];
    return {
      kind: 'middleware',
      files: [
        { path: declaredFile(FOLDER, name), contents: renderTemplate('middleware/middleware.fudapi.tmpl', { name, halves: lines.join('\n') }), what: 'the declaration: its halves, and what it adds to ctx' },
        ...(halves.server ? [half('server', target.config.server)] : []),
        ...(halves.client ? [half('client', target.config.browser)] : []),
      ],
      pkgs: ['@fudic/http'],
      use: ['Use it in a chain of a .fudapi:  chain', `                                    use ${name}`],
    };
  });
}
