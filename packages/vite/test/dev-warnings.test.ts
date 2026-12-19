/**
 * Finding 132: in `fudic dev`, a warning of the compiler is said like the typecheck says one,
 * its place, its code and its link, without Vite's `warning:` and the `Plugin` and `File` lines
 * that repeat them.
 */

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLogger, createServer } from 'vite';
import { describe, expect, it } from 'vitest';
import { fudic } from '../src/index.js';
import { runtimeAlias } from './helpers/alias.js';

const CARD = `<x-card>
  <template shadowrootmode="open">
    <h2>Title</h2>
  </template>
</x-card>
`;

describe('a warning of the compiler in fudic dev (finding 132)', () => {
  it('is its line and its link, as the typecheck writes it', async () => {
    const root = mkdtempSync(join(tmpdir(), 'fudic-dev-warnings-'));
    const file = join(root, 'x-card.fud');
    writeFileSync(file, CARD);
    const logged: string[] = [];
    const customLogger = createLogger('silent');
    customLogger.warn = (text) => void logged.push(text);
    customLogger.warnOnce = (text) => void logged.push(text);
    const server = await createServer({
      root,
      customLogger,
      configFile: false,
      // The component's render imports the writer (SDD-95 §4.1), which a temporary folder
      // resolves only through the alias.
      resolve: { alias: { ...runtimeAlias } },
      server: { middlewareMode: true, ws: false },
      plugins: [fudic({ liveCheck: false })],
    });
    try {
      await server.ssrLoadModule(file);
    } finally {
      await server.close();
    }
    const warning = logged.find((text) => text.includes('FUD1445'));
    expect(warning, logged.join('\n---\n')).toMatch(/^x-card\.fud:3:\d+ - warning FUD1445: .+\n\n {2}https:\/\/\S+FUD1445$/u);
  });
});
