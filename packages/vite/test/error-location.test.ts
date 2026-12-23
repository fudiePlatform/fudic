/**
 * Where an error of the prerender was thrown, as the author wrote it: the first frame of the
 * project, through the map of the chunk it ran in.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { errorLocation } from '../src/error-location.js';

const root = mkdtempSync(join(tmpdir(), 'fudic-errloc-'));

/** An error whose stack is exactly `frames`, under a first line. */
function thrownAt(...frames: string[]): Error {
  const error = new Error('boom');
  error.stack = ['Error: boom', ...frames].join('\n');
  return error;
}

describe('errorLocation', () => {
  it('is nothing for what is not an error, or a stack with no frame of the project', () => {
    expect(errorLocation('boom', root)).toBeUndefined();
    const bare = new Error('boom');
    delete bare.stack;
    expect(errorLocation(bare, root)).toBeUndefined();
    expect(
      errorLocation(
        thrownAt(
          '    at native',
          '    at f (node:internal/modules/run:1:2)',
          `    at g (${join(tmpdir(), 'elsewhere.js')}:3:4)`,
          `    at h (${join(root, 'node_modules', 'dep', 'index.js')}:5:6)`,
          `    at i (${join(root, 'packages', 'a', 'node_modules', 'dep', 'index.js')}:7:8)`,
          `    at j (${join(root, '.fudic', 'edge', 'page.js')}:9:10)`,
        ),
        root,
      ),
    ).toBeUndefined();
  });

  it('names the first frame of the project, relative to its root, as a path or as a URL', () => {
    const file = join(root, 'src', 'server', 'a.ts');
    expect(errorLocation(thrownAt(`    at f (${file}:3:7)`, `    at ${file}:9:9`), root)).toBe('src/server/a.ts:3:7');
    expect(errorLocation(thrownAt(`    at ${pathToFileURL(file).href}:4:1`), root)).toBe('src/server/a.ts:4:1');
  });

  it('asks the cause first: that is where the line someone wrote is', () => {
    const cause = thrownAt(`    at f (${join(root, 'src', 'server', 'b.ts')}:2:3)`);
    const wrapper = new Error('/page: boom', { cause });
    expect(errorLocation(wrapper, root)).toBe('src/server/b.ts:2:3');
    // A cause with nothing of the project leaves the wrapper's own stack.
    const outside = new Error('/page: boom', { cause: thrownAt('    at native') });
    outside.stack = thrownAt(`    at f (${join(root, 'src', 'c.ts')}:1:1)`).stack!;
    expect(errorLocation(outside, root)).toBe('src/c.ts:1:1');
  });

  describe('a frame of a chunk with its map', () => {
    const edge = join(root, '.fudic', 'edge');
    let thrown: unknown;
    beforeAll(async () => {
      mkdirSync(edge, { recursive: true });
      // A minified chunk of `src/server/boom.ts`: the `throw` is on line 4 of the source.
      const source = "function explode() {\n  // why\n  // not\n  throw new Error('boom');\n}\nexplode();\n";
      writeFileSync(
        join(edge, 'boom.js'),
        "export function run(){function n(){throw Error(`boom`)}n()}\n//# sourceMappingURL=boom.js.map\n",
      );
      writeFileSync(
        join(edge, 'boom.js.map'),
        JSON.stringify({
          version: 3,
          file: 'boom.js',
          sources: ['../../src/server/boom.ts'],
          sourcesContent: [source],
          names: [],
          mappings: 'sBAAA,SAAS,IAGP,MAAM,cAAc,CACtB,CACA,GAAS',
        }),
      );
      // A chunk whose map maps nothing: its frame is named as it is.
      writeFileSync(join(edge, 'blank.js'), 'export const blank = 1;\n//# sourceMappingURL=blank.js.map\n');
      writeFileSync(join(edge, 'blank.js.map'), JSON.stringify({ version: 3, file: 'blank.js', sources: [], names: [], mappings: '' }));
      process.setSourceMapsEnabled(true);
      const boom = (await import(pathToFileURL(join(edge, 'boom.js')).href)) as { run(): void };
      await import(pathToFileURL(join(edge, 'blank.js')).href);
      try {
        boom.run();
      } catch (error) {
        thrown = error;
      }
    });

    it('is named at the line of its source, not of the chunk', () => {
      expect(errorLocation(thrown, root)).toMatch(/^src\/server\/boom\.ts:4:\d+$/u);
    });

    it('is named as it is when the map has nothing for it', () => {
      const blank = pathToFileURL(join(edge, 'blank.js')).href;
      // The chunk is under `.fudic`, so with nothing in its map it is not the author's frame.
      expect(errorLocation(thrownAt(`    at ${blank}:1:1`), root)).toBeUndefined();
    });
  });
});
