/**
 * Acceptance criterion §6.1 — a new project BUILDS. `fudic new demo` is applied to a real
 * temporary directory and the tree it produced goes through a real `vite build` with the
 * workspace plugin, which prerenders `/` from the generated layout + route.
 *
 * The criterion's `pnpm install` is replaced by workspace aliases, exactly as the plugin's
 * own build tests do: installing for real would need the `@fudic/*` packages published to
 * npm, which they are not. What the criterion is about — that the generated tree compiles
 * and renders — is verified whole.
 */

import { describe, expect, it, beforeAll } from 'vitest';
import { build } from 'vite';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fudic } from '@fudic/vite';
import { planNew } from '../src/plans/new.js';
import { planComponent } from '../src/plans/component.js';
import { apply } from '../src/apply.js';
import { nodeReadIo, nodeWriteIo } from '../src/io.js';
import { RecordingRunner } from './helpers.js';
import type { NewOptions } from '../src/types.js';

const ssrDist = fileURLToPath(new URL('../../ssr/dist/index.js', import.meta.url));
const transportDist = fileURLToPath(new URL('../../transport/dist/index.js', import.meta.url));
// The client chunk of a component imports the runtime: `@fudic/core` is only needed once
// there is a component in the tree, which is why the alias arrived with this test's component.
const coreDist = fileURLToPath(new URL('../../core/dist/index.js', import.meta.url));
// And since SDD-85 every client chunk imports its template from `@fudic/dom` (`template`), which the
// generated `package.json` declares and this alias stands in for.
const domDist = fileURLToPath(new URL('../../dom/dist/index.js', import.meta.url));
// The style guide is a dependency the plugin finds by its `fudic.json`, in `node_modules`: linked
// there as the install would link it.
const guidePackage = fileURLToPath(new URL('../../guide/', import.meta.url));
/**
 * The counter of the welcome page (CLI-33) imports `@fudic/core`: the typecheck of the build reads
 * its types from the project's `node_modules`, as it would after `pnpm install`.
 */
const corePackage = fileURLToPath(new URL('../../core/', import.meta.url));

describe('fudic new → vite build (§6.1)', () => {
  let output: { fileName: string; code?: string; source?: string }[];
  let root: string;

  beforeAll(async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'fudic-new-'));
    const opts: NewOptions = {
      cwd,
      force: false,
      id: 'demo',
      prefix: 'app',
      pm: 'pnpm',
      install: false,
      git: false,
      sw: true,
      layout: { own: '_layout' },
      target: 'static',
    };

    const runner = new RecordingRunner();
    const plan = await planNew('demo', opts, nodeReadIo());
    expect(plan.errors).toEqual([]);
    await apply(plan, opts, nodeWriteIo(), runner);
    expect(runner.commands).toEqual([]); // --no-install --no-git: nothing spawned

    root = join(cwd, 'demo');
    mkdirSync(join(root, 'node_modules', '@fudic'), { recursive: true });
    symlinkSync(guidePackage, join(root, 'node_modules', '@fudic', 'guide'), 'junction');
    symlinkSync(corePackage, join(root, 'node_modules', '@fudic', 'core'), 'junction');

    // A generated COMPONENT goes through the same build, wired into the generated route.
    // It has no `@code` at all, and this is what proves that costs nothing: the build emits a
    // client chunk for every component regardless of level (SDD-15), so if a component with
    // nothing to run broke that emit, it would break here.
    // Written by hand, not imported from `@fudic/conventions`: this test is the end-to-end
    // check that the two sides agree, and a literal is what keeps it from agreeing with
    // itself.
    const componentOpts = {
      cwd: root,
      force: false,
      dir: 'src/components',
      wireInto: ['src/routes/index.fud'],
      style: true,
      slot: true,
      test: false,
      spec: false,
    };
    const component = await planComponent('app-button', componentOpts, nodeReadIo());
    expect(component.errors).toEqual([]);
    await apply(component, componentOpts, nodeWriteIo(), runner);
    const result = (await build({
      root,
      logLevel: 'silent',
      // The generated `vite.config.ts` is not loaded: resolving its own `vite` and
      // `@fudic/vite` imports would need the install this test deliberately replaces with
      // workspace aliases. Its content is asserted separately in new.test.ts.
      configFile: false,
      resolve: { alias: { '@fudic/ssr': ssrDist, '@fudic/transport': transportDist, '@fudic/core': coreDist, '@fudic/dom': domDist } },
      plugins: [fudic()],
      build: { write: false, minify: false },
    })) as unknown as { output: { fileName: string; code?: string; source?: string }[] };
    output = result.output;
  }, 120_000);

  it('prerenders / from the generated layout and route', () => {
    const html = output.find((file) => file.fileName === 'index.html');
    expect(html, output.map((file) => file.fileName).join(', ')).toBeDefined();

    const text = String(html!.source);
    expect(text).toContain('<!DOCTYPE html>');
    // The welcome page (CLI-33), with the counter it shows working.
    expect(text).toContain('<title>demo: made with Fudic</title>');
    expect(text).toContain('<h1>Your app is ready.');
    expect(text).toContain('<app-counter');
    // The layout writes `fudic:runtime`, a marker rather than a URL, and the build answers
    // it with the bootstrap it actually emitted — under the hashed name it gave it. The
    // template used to write `/fudic-main.js` by hand, which named a file no build produces:
    // FUD0363 from the asset check and FUD0391 from the Service Worker shell, on every
    // generated project.
    // Finished at build (SDD-92): no nonce, let in by 'self' of the policy in its <meta>,
    // and no integrity: it proved the entry and none of its imports (SDD-93 task 31).
    expect(text).toMatch(/<script type="module" src="\/fudic-(main|boot)-[0-9a-f]+\.js"><\/script>/u);
    expect(text).not.toContain('integrity=');
    expect(text).not.toContain('"/fudic-main.js"');
  });

  it('puts @fudic/guide and the brand\'s fonts.css in the page, pruned, in one <style> (SDD-89 criteria 2, 18)', () => {
    const text = String(output.find((file) => file.fileName === 'index.html')!.source);
    expect(text).not.toContain('fudic:css');
    expect(text).not.toMatch(/<link rel="stylesheet" href="\/assets\/guide-/u);
    const style = /<style>([\s\S]*?)<\/style>/u.exec(text)?.[1];
    expect(style, text).toBeDefined();
    expect(style).toContain('light-dark(');
    // The page writes text, so the guide names the font, and the brand's face stays (§4.2).
    expect(style).toContain('@font-face');
  });

  it("puts the brand's tokens.css after the guide's tokens, so the brand's value wins (CLI-41)", () => {
    const text = String(output.find((file) => file.fileName === 'index.html')!.source);
    const style = /<style>([\s\S]*?)<\/style>/u.exec(text)![1]!;
    const accents = [...style.matchAll(/--guide-accent:/gu)].map((m) => m.index);
    expect(accents).toHaveLength(2);
    // The guide's comes with the rest of its tokens, the brand's after them.
    expect(style.indexOf('--guide-space-1:')).toBeLessThan(accents[1]!);
    expect(style.lastIndexOf('--guide-space-1:')).toBeLessThan(accents[1]!);
  });

  it('publishes the favicon and the font with a hash; the preload and the url() name the same file (SDD-89 criterion 3)', () => {
    const text = String(output.find((file) => file.fileName === 'index.html')!.source);
    expect(text).toMatch(/<link rel="icon" href="\/assets\/favicon-[\w-]+\.svg">/u);
    const font = /<link\s+rel="preload"\s+href="(\/assets\/inter-tight-wght-400-600-[\w-]+\.woff2)"\s+as="font"\s+type="font\/woff2"\s+crossorigin>/u.exec(text)?.[1];
    expect(font, text).toBeDefined();
    expect(text).toContain(`url(${font})`);
    expect(output.some((file) => font!.endsWith(file.fileName))).toBe(true);
    expect(output.some((file) => /^assets\/favicon-[\w-]+\.svg$/u.test(file.fileName))).toBe(true);
  });

  it('hints the font with as=font, its type and crossorigin, and never the favicon (SDD-89 criterion 3)', () => {
    const manifest = JSON.parse(String(output.find((file) => file.fileName === 'fudic-routes.json')!.source)) as {
      hints?: string[][];
      routes: { pattern: string; hints?: number }[];
    };
    // Each list once, at the top; a route names its list by index.
    const at = manifest.routes.find((r) => r.pattern === '/')!.hints;
    const hints = at === undefined ? [] : manifest.hints![at]!;
    expect(hints.some((h) => /^<\/assets\/inter-tight-wght-400-600-[\w-]+\.woff2>; rel=preload; as=font; type="font\/woff2"; crossorigin$/u.test(h))).toBe(true);
    expect(hints.join('\n')).not.toContain('favicon');
    // The sheet is in the page: no hint of one.
    expect(hints.some((h) => h.includes('as=style'))).toBe(false);
  });

  it('publishes the route in the manifest', () => {
    const manifest = output.find((file) => file.fileName === 'fudic-routes.json');
    expect(manifest).toBeDefined();
    const parsed = JSON.parse(String(manifest!.source)) as { routes: { pattern: string }[] };
    expect(parsed.routes.map((route) => route.pattern)).toEqual(['/']);
  });

  it('emits the Service Worker, because the tree declares sw.json', () => {
    expect(output.some((file) => file.fileName === 'fudic-sw.js')).toBe(true);
  });

  it('emits the client chunk of a generated component, with no @code and all', () => {
    // `assets/h/app-button-<hash>.js`: the chunk SDD-15 emits per component. Its presence is
    // the answer to the one thing the template left unverified — a component with nothing to
    // run is inert, not something the emit chokes on.
    expect(output.some((file) => /^assets\/h\/app-button-.*\.js$/u.test(file.fileName))).toBe(true);
  });
});

describe('fudic new, without its font (SDD-89 criterion 4)', () => {
  it('deleting src/brand/fonts/, fonts.css and their two lines builds with no warning, in the system font', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'fudic-new-nofont-'));
    const opts: NewOptions = {
      cwd,
      force: false,
      id: 'demo',
      prefix: 'app',
      pm: 'pnpm',
      install: false,
      git: false,
      sw: true,
      layout: { own: '_layout' },
      target: 'static',
    };
    const plan = await planNew('demo', opts, nodeReadIo());
    await apply(plan, opts, nodeWriteIo(), new RecordingRunner());
    const root = join(cwd, 'demo');
    mkdirSync(join(root, 'node_modules', '@fudic'), { recursive: true });
    symlinkSync(guidePackage, join(root, 'node_modules', '@fudic', 'guide'), 'junction');
    symlinkSync(corePackage, join(root, 'node_modules', '@fudic', 'core'), 'junction');

    rmSync(join(root, 'src', 'brand', 'fonts'), { recursive: true });
    rmSync(join(root, 'src', 'brand', 'fonts.css'));
    const layoutFile = join(root, 'src', 'layouts', '_layout.fud');
    const layout = readFileSync(layoutFile, 'utf8');
    // Its two links, as the brand's README says: the preload and the stylesheet.
    const preload = /\n *<link\s+rel="preload"[^>]*fonts\/inter-tight[^>]*>/u;
    const stylesheet = /\n *<link rel="stylesheet" href="[^"]*fonts\.css">/u;
    expect(layout).toMatch(preload);
    expect(layout).toMatch(stylesheet);
    const without = layout.replace(preload, '').replace(stylesheet, '');
    writeFileSync(layoutFile, without);

    const warnings: string[] = [];
    const noop = (): void => {};
    const result = (await build({
      root,
      logLevel: 'warn',
      customLogger: {
        info: noop,
        warn: (m: string) => warnings.push(m),
        warnOnce: (m: string) => warnings.push(m),
        error: (m: string) => warnings.push(m),
        clearScreen: noop,
        hasErrorLogged: () => false,
        hasWarned: false,
      },
      configFile: false,
      resolve: { alias: { '@fudic/ssr': ssrDist, '@fudic/transport': transportDist, '@fudic/core': coreDist, '@fudic/dom': domDist } },
      plugins: [fudic()],
      build: { write: false, minify: false },
    })) as unknown as { output: { fileName: string; source?: string }[] };
    expect(warnings.filter((w) => /FUD\d{4}/u.test(w) && !w.includes('FUD0870'))).toEqual([]);
    const text = String(result.output.find((file) => file.fileName === 'index.html')!.source);
    expect(text).not.toContain('@font-face');
    expect(text).not.toContain('woff2');
    // The guide still names the font, and falls back to the system's.
    expect(text).toMatch(/--guide-font-sans:\s*"Inter Tight",\s*"Inter Tight Fallback",[^;]*sans-serif/u);
  }, 120_000);
});
