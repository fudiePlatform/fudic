/**
 * Finding 52: the prerender runs the server's chunks from inside the project, as the preview
 * runs `.fudic/edge`. A module of `src/server` that resolves a package of the project when it
 * loads — `createRequire(import.meta.url).resolve(…)` — found nothing from a folder of the
 * system's, and the failure reached the build as «window is not defined».
 */

import { describe, it, expect } from 'vitest';
import { build } from 'vite';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fudic } from '../src/index.js';
import { httpAlias, writeHttpTypecheckConfig } from './helpers/http-project.js';

const LAYOUT = '<!DOCTYPE html>\n<html>\n<head>@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';

const PAGE = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="server" href="./index.fudapi">
<head><title>Home</title></head>
<h1>@data.title</h1>
`;

const SERVER = `// @ts-nocheck -- the test project has no Node types; what matters is where it runs.
import { createRequire } from 'node:module';
import { load } from 'fudic:routes/index';

// Resolved when the module loads, from where the module is.
const where = createRequire(import.meta.url).resolve('local-pkg/package.json');

load.handle(() => ({ title: where.includes('local-pkg') ? 'found' : 'lost' }));
`;

interface OutFile {
  readonly fileName: string;
  readonly source?: string | Uint8Array;
}

describe('vite build — the prerender resolves as the project does (finding 52)', () => {
  it('a package of the project is found by a server module while the pages are written', async () => {
    const root = mkdtempSync(join(tmpdir(), 'fudic-prerender-resolve-'));
    for (const dir of ['src/routes', 'src/layouts', 'src/server', 'node_modules/local-pkg']) mkdirSync(join(root, dir), { recursive: true });
    writeHttpTypecheckConfig(root);
    writeFileSync(join(root, 'src/layouts/_layout.fud'), LAYOUT);
    writeFileSync(join(root, 'src/routes/index.fud'), PAGE);
    writeFileSync(join(root, 'src/routes/index.fudapi'), 'load ssg\n  title  str\n');
    writeFileSync(join(root, 'src/server/index.ts'), SERVER);
    writeFileSync(join(root, 'node_modules/local-pkg/package.json'), JSON.stringify({ name: 'local-pkg', version: '1.0.0' }));
    writeFileSync(join(root, 'fudic.json'), JSON.stringify({ id: 'test' }));
    const result = (await build({
      root,
      logLevel: 'silent',
      resolve: { alias: httpAlias },
      plugins: [fudic()],
      build: { write: false, minify: false },
    })) as unknown as { output: OutFile[] };
    const page = result.output.find((o) => o.fileName === 'index.html')!;
    expect(String(page.source)).toContain('<h1>found</h1>');
    // And the folder it ran in is gone.
    expect(existsSync(join(root, '.fudic')) ? readdirSync(join(root, '.fudic')).filter((f) => f.startsWith('prerender-')) : []).toEqual([]);
  }, 120_000);
});
