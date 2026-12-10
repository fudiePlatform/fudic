/**
 * Finding 72: what a component may adopt, answered once for the editor and for the typecheck of
 * `dev` and the build — and `FUD0744`, which the typecheck now reports on save.
 */

import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { readProjectConfig } from '@fudic/config';
import type { GuideFs } from '@fudic/resolve';
import { adoptedStyleDiagnostics, createProjectChecker, parseFud, styleChoiceOf, toPosix, type StyleChoice } from '../src/index.js';

const APP = '/ws/shop';
const GUIDE = `${APP}/node_modules/@acme/guide`;
const json = (value: unknown): string => JSON.stringify(value);

/** An app on a guide whose `input.css` it extracted into `src/guide`. */
const FILES: Readonly<Record<string, string>> = {
  [`${APP}/package.json`]: json({ name: 'shop', dependencies: { '@acme/guide': '*' } }),
  [`${APP}/fudic.json`]: json({ kind: 'app', id: 'shop', styles: { panel: 'panel.css' }, guide: { pieces: 'src/guide' } }),
  [`${APP}/panel.css`]: '.panel { padding: 0; }',
  [`${APP}/src/guide/input.css`]: ':where(input) { border: 2px solid; }',
  [`${GUIDE}/package.json`]: json({ name: '@acme/guide' }),
  [`${GUIDE}/fudic.json`]: json({ kind: 'lib', globalStyles: { base: 'base.css' }, styles: { panel: 'other.css' }, guide: { sheet: 'guide.css' } }),
  [`${GUIDE}/base.css`]: '* { margin: 0; }',
  [`${GUIDE}/guide.css`]: '@import "./base.css";\n@import "./input.css";\n@import "./button.css";\n@import "./panel.css";',
  [`${GUIDE}/input.css`]: ':where(input) { border: 1px solid; }',
  [`${GUIDE}/button.css`]: ':where(button) { padding: 0; }',
  [`${GUIDE}/panel.css`]: '.panel { margin: 0; }',
  [`${GUIDE}/other.css`]: '',
};

function memory(files: Readonly<Record<string, string>>): GuideFs {
  return {
    readFile: (path) => files[path],
    realPath: (path) => path,
    cssFiles: (dir) => {
      const names = Object.keys(files).filter((f) => f.startsWith(`${dir}/`) && !f.slice(dir.length + 1).includes('/'));
      return names.length === 0 ? undefined : names.map((f) => f.slice(dir.length + 1)).filter((n) => n.endsWith('.css')).sort();
    },
  };
}

const nearestOf = (root: string, files: Readonly<Record<string, string>>) => {
  const config = readProjectConfig(root, { exists: (p) => p in files, read: (p) => files[p]! }).config!;
  return { root, config };
};

describe('styleChoiceOf', () => {
  it('the chain of the package that owns the file, root first: its styles, then the pieces through the files that win', () => {
    const choice = styleChoiceOf(`${APP}/src/components/app-x.fud`, memory(FILES), nearestOf(APP, FILES))!;
    // `panel` is the guide's style first, so the guide's piece of that name is not added again.
    expect(choice.names).toEqual(['panel', 'input', 'button']);
    expect(choice.pieces.map((p) => [p.name, p.path])).toEqual([
      ['input', `${APP}/src/guide/input.css`],
      ['button', `${GUIDE}/button.css`],
    ]);
  });

  it('a guide nobody extracted from is read as it is; a chain with no guide gives its styles alone', () => {
    const untouched = { ...FILES, [`${APP}/fudic.json`]: json({ kind: 'app', id: 'shop' }) };
    delete (untouched as Record<string, string>)[`${APP}/src/guide/input.css`];
    const choice = styleChoiceOf(`${APP}/x.fud`, memory(untouched), null)!;
    expect(choice.pieces.map((p) => [p.name, p.path])).toEqual([
      ['input', `${GUIDE}/input.css`],
      ['button', `${GUIDE}/button.css`],
    ]);
    const plain = {
      '/p/package.json': json({ name: 'p' }),
      '/p/fudic.json': json({ kind: 'app', id: 'p', styles: { card: 'card.css' } }),
      '/p/card.css': '',
    };
    expect(styleChoiceOf('/p/x.fud', memory(plain), null)).toEqual({ names: ['card'], pieces: [] });
  });

  it('remembers each package in the cache it is given', () => {
    const cache = new Map<string, StyleChoice>();
    const fs = memory(FILES);
    const first = styleChoiceOf(`${APP}/a.fud`, fs, null, cache);
    expect(cache.get(APP)).toBe(first);
    expect(styleChoiceOf(`${APP}/b.fud`, fs, null, cache)).toBe(first);
    expect(styleChoiceOf(`${APP}/b.fud`, fs, null)).not.toBe(first);
  });

  it('with no package around the file, the nearest fudic.json alone; with neither, nothing', () => {
    const lone = { [`/lone/fudic.json`]: json({ kind: 'app', id: 'x', styles: { card: 'card.css' } }), '/lone/card.css': '' };
    expect(styleChoiceOf('/lone/x.fud', memory(lone), nearestOf('/lone', lone))!.names).toEqual(['card']);
    expect(styleChoiceOf('/none/x.fud', memory({}), null)).toBeNull();
    // A package with no fudic.json in its chain and nothing near: no answer either.
    expect(styleChoiceOf('/bare/x.fud', memory({ '/bare/package.json': json({ name: 'bare' }) }), null)).toBeNull();
  });
});

describe('adoptedStyleDiagnostics', () => {
  const component = (attr: string): string =>
    `<app-x>\n  <template shadowrootmode="open" shadowrootadoptedstylesheets="${attr}"><p>x</p></template>\n</app-x>\n`;

  it('FUD0744 for each name the root template chooses that is not choosable; nothing for a page', () => {
    const doc = parseFud(component('panel panle')).document;
    expect(adoptedStyleDiagnostics(doc, ['panel']).map((d) => d.code)).toEqual(['FUD0744']);
    expect(adoptedStyleDiagnostics(parseFud('<link rel="layout" href="./l.fud">\n<p>x</p>\n').document, [])).toEqual([]);
  });

  it('the project checker reports it on the component, as the build does', () => {
    const root = toPosix(mkdtempSync(join(tmpdir(), 'fudic-style-choice-')));
    const files: Record<string, string> = {
      'tsconfig.json': json({ compilerOptions: { strict: true, module: 'ESNext', moduleResolution: 'bundler', target: 'ES2024', lib: ['ES2024', 'DOM'] }, include: ['**/*.fud'] }),
      'fudic.json': json({ kind: 'app', id: 'shop', prefix: 'app', styles: { panel: 'panel.css' } }),
      'panel.css': '.panel { padding: 0; }',
      'src/components/app-x.fud': component('panel panle'),
    };
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    const found = createProjectChecker({ root }).check().problems.filter((p) => p.code === 'FUD0744');
    expect(found.map((p) => [p.file, p.message.slice(0, 8)])).toEqual([[`${root}/src/components/app-x.fud`, '"panle" ']]);
  });
});
