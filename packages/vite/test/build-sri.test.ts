/**
 * Finding 128: a built page names its entries with `integrity`, the SHA-384 of the file as it was
 * written, and nothing of the build keeps a placeholder: neither the page, nor the edge that
 * renders it again on each request.
 */

import { describe, expect, it } from 'vitest';
import { build } from 'vite';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fudic } from '../src/index.js';
import { runtimeAlias, writeTypecheckConfig } from './helpers/alias.js';

const LAYOUT = `<!DOCTYPE html>
<html>
<head>
  <script type="module" src="fudic:runtime"></script>
  @RenderHead()
</head>
<body>@RenderBody()</body>
</html>
`;

const INDEX = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-toggle.fud">
<head><title>Home</title></head>
<app-toggle></app-toggle>
`;

const TOGGLE = `@code {
  import { signal } from '@fudic/core';
  const on = signal(false);
  function flip() { on.set(!on()); }
}

<app-toggle>
  <template shadowrootmode="open">
    <button @click="@flip">@on()</button>
  </template>
</app-toggle>
`;

function filesOf(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesOf(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

const integrity = (file: string): string => `sha384-${createHash('sha384').update(readFileSync(file)).digest('base64')}`;

describe('vite build — Subresource Integrity (finding 128)', () => {
  it('the page names its coordinator with the integrity of the file, and no placeholder is left', async () => {
    const root = mkdtempSync(join(tmpdir(), 'fudic-sri-build-'));
    for (const dir of ['src/routes', 'src/layouts', 'src/components']) mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, 'src/layouts/_layout.fud'), LAYOUT);
    writeFileSync(join(root, 'src/routes/index.fud'), INDEX);
    writeFileSync(join(root, 'src/components/app-toggle.fud'), TOGGLE);
    writeFileSync(join(root, 'fudic.json'), JSON.stringify({ id: 'test' }));
    writeTypecheckConfig(root);
    await build({
      root,
      logLevel: 'silent',
      resolve: { alias: { ...runtimeAlias } },
      plugins: [fudic()],
      build: { outDir: join(root, 'dist'), minify: false },
    });
    const dist = join(root, 'dist');
    const html = readFileSync(join(dist, 'index.html'), 'utf8');
    const tag = /<script type="module"[^>]* src="\/(fudic-main-[\w-]+\.js)" integrity="([^"]+)">/u.exec(html);
    expect(tag).not.toBeNull();
    expect(tag![2]).toBe(integrity(join(dist, tag![1]!)));
    const everything = [...filesOf(dist), ...filesOf(join(root, '.fudic', 'edge'))].filter((f) => /\.(?:html|m?js)$/u.test(f));
    expect(everything.filter((f) => readFileSync(f, 'utf8').includes('FUDICSRI'))).toEqual([]);
    // The edge renders the same page on each request with the same integrity.
    expect(filesOf(join(root, '.fudic', 'edge')).some((f) => readFileSync(f, 'utf8').includes(tag![2]!))).toBe(true);
  }, 120_000);
});
