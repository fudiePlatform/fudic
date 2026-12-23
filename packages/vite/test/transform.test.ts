/**
 * SDD-19 §4.6 core: the `.fud` → module transform. A page emits the streaming
 * generator with `.fud` imports; a component emits its render module with `.fud`
 * imports of the children it uses. Exercises the emit-with-`.fud` path end to end
 * over the real fixtures.
 */

import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { transformFud } from '../src/transform.js';
import { nodeIo } from '../src/io.js';

/** Every page links a layout (SDD-88): the smallest one, which adds nothing to the body. */
const LAYOUT = `<!DOCTYPE html>
<html>
<head>@RenderHead()</head>
<body>@RenderBody()</body>
</html>
`;

const fixture = (name: string): string =>
  fileURLToPath(new URL(`../../compiler/fixtures/${name}`, import.meta.url));

describe('transformFud', () => {
  it('emits a page that writes into the request’s writer, importing components by .fud', () => {
    // The fixture page is a route since SDD-88: it awaits its layout's pieces. Since SDD-95 it
    // writes bytes into `$w` instead of yielding a tree.
    const result = transformFud(fixture('home.fud'), nodeIo());
    expect(result).not.toBeNull();
    const code = result!.code;
    expect(code).toContain('export async function page($w, data, io, $ioc, $props) {');
    expect(code).toContain("from './_layout.fud';");
    expect(code).toContain("from './app-card.fud';");
    expect(code).toContain("from './app-badge.fud';");
    expect(code).not.toContain('.mjs'); // Vite owns the graph, not the standalone .mjs
  });

  it('emits a component as a render module importing its used children by .fud', () => {
    const result = transformFud(fixture('app-card.fud'), nodeIo());
    expect(result).not.toBeNull();
    const code = result!.code;
    expect(code).toContain('export const tag = "app-card";');
    expect(code).toContain('export function render($w, $host, props, $ioc) {');
    expect(code).toContain("import { render as renderAppButton } from './app-button.fud';");
  });

  it('emits a leaf component that imports no other component, only the writer', () => {
    const code = transformFud(fixture('app-badge.fud'), nodeIo())!.code;
    expect(code).toContain('export const tag = "app-badge";');
    // Its static pieces are encoded by `@fudic/ssr`'s `statics` (SDD-95 §4.1): that, and nothing else.
    expect(code.match(/^import .*$/gmu)).toEqual(["import { statics, startTag } from '@fudic/ssr';"]);
  });

  it('returns null for a non-.fud id', () => {
    expect(transformFud('/some/module.ts', nodeIo())).toBeNull();
  });

  it('produces a Source Map v3 anchored to the .fud (SDD-19 §4.6)', () => {
    const id = fixture('home.fud');
    const result = transformFud(id, nodeIo())!;
    expect(result.map.version).toBe(3);
    expect(result.map.sources).toEqual([id.replace(/\\/gu, '/')]);
    expect(result.map.sourcesContent[0]).toContain('<link rel="layout" href="./_layout.fud">'); // the real .fud text
    expect(result.map.mappings.length).toBeGreaterThan(0); // Base64 VLQ segments present
  });

  // BUG-23 §4.4, criteria 17–19, retired by SDD-35 §4.7: the build typechecks now, and
  // TypeScript says each of these with more to say (TS2741, TS2561, …). Saying them here too
  // would be the same error twice, so the transform says nothing about the contract — and
  // `build-typecheck.test.ts` is where the build is seen failing on it.
  describe('the component contract (FUD0197–FUD0199, retired)', () => {
    /** A page linking one `app-circle`, written to a temp dir and transformed. */
    function contractOf(body: string, circle: string): readonly string[] {
      const root = mkdtempSync(join(tmpdir(), 'fudic-contract-'));
      writeFileSync(join(root, 'app-circle.fud'), circle);
      writeFileSync(join(root, '_layout.fud'), LAYOUT);
      const page = '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./app-circle.fud">\n' + `${body}\n`;
      writeFileSync(join(root, 'page.fud'), page);
      return transformFud(join(root, 'page.fud'), nodeIo())!.diagnostics.map((d) => d.code);
    }

    const CIRCLE =
      '@code {\n  const { name } = props<{ name: string }>();\n}\n' +
      '<app-circle>\n  <template shadowrootmode="open"><b>@name</b><slot name="PEPITO"></slot></template>\n</app-circle>\n';

    it('no longer reports the required prop, the unknown prop or the unknown slot', () => {
      expect(contractOf('<app-circle></app-circle>', CIRCLE)).toEqual([]);
      expect(contractOf('<app-circle .name="a" .x="1"></app-circle>', CIRCLE)).toEqual([]);
      expect(contractOf('<app-circle .name="a"><i slot="no"></i></app-circle>', CIRCLE)).toEqual([]);
    });

    it('says nothing when the host honours the contract', () => {
      const ok = '<app-circle .name="a"><i slot="PEPITO"></i></app-circle>';
      expect(contractOf(ok, CIRCLE)).toEqual([]);
    });
  });

  // SDD-38 §6.21. Here and not in the compiler's own suite because the rule READS the module
  // next door: it is the one contract that needs a filesystem to be asked at all.
  describe('the injection contract (FUD0680)', () => {
    /** A page with one component injecting `Cart` out of the service module written here. */
    function injectionOf(service: string): readonly string[] {
      const root = mkdtempSync(join(tmpdir(), 'fudic-di-'));
      writeFileSync(join(root, 'cart.ts'), service);
      writeFileSync(
        join(root, 'app-panel.fud'),
        "@code {\n  import { inject } from '@fudic/di';\n  import { Cart } from './cart';\n\n" +
          '  const cart = inject(Cart);\n}\n' +
          '<app-panel>\n  <template shadowrootmode="open"><b>@(cart.id)</b></template>\n</app-panel>\n',
      );
      writeFileSync(join(root, '_layout.fud'), LAYOUT);
      const page = '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./app-panel.fud">\n<app-panel></app-panel>\n';
      writeFileSync(join(root, 'page.fud'), page);
      return transformFud(join(root, 'page.fud'), nodeIo())!.diagnostics.map((d) => d.code);
    }

    it('reports a service module that enrols nothing', () => {
      expect(injectionOf('export class Cart {\n  readonly id = 1;\n}\n')).toEqual(['FUD0680']);
    });

    it('says nothing once the module enrols it', () => {
      expect(
        injectionOf(
          "import { Service } from '@fudic/di';\nexport class Cart {\n  readonly id = 1;\n}\nService(Cart);\n",
        ),
      ).toEqual([]);
    });
  });
});
