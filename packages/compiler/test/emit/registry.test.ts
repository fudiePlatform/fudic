/**
 * The build's `ComponentRegistry` (BUG-23 task 17, criteria 17–19).
 *
 * Only a caller that RESOLVED the graph can say what a child declares, because that is a fact
 * about another file. This is the seam where the semantic pass gets that answer without the
 * pass itself ever touching the filesystem — and where `undefined` keeps meaning «I cannot
 * know» for a tag the graph never reached.
 */

import { describe, expect, it } from 'vitest';
import { resolveComponents, graphRegistry, contractDiagnostics } from '../../src/emit/index.js';
import { memoryIo, withLayout } from './_support.js';

/** A component `tag` whose shadow root holds `markup`, with `code` in front of it. */
const component = (tag: string, code: string, markup: string): string =>
  `${code}<${tag}>\n  <template shadowrootmode="open">${markup}</template>\n</${tag}>\n`;

const CIRCLE = component(
  'app-circle',
  '@code {\n  const { name, tone = "warm" } = props<{ name: string; tone?: string }>();\n}\n',
  '<b>@name</b><slot name="PEPITO"></slot><slot></slot>',
);

/** A route that links `app-circle` and holds `inner` in its markup. */
const page = (inner: string): string =>
  '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./app-circle.fud">\n' + `${inner}\n`;

const graphOf = (inner: string, circle: string = CIRCLE): ReturnType<typeof resolveComponents> =>
  resolveComponents('/page.fud', memoryIo(withLayout({ '/page.fud': page(inner), '/app-circle.fud': circle })));

describe('graphRegistry', () => {
  it('answers what a component the graph reached is and declares', () => {
    const registry = graphRegistry(graphOf('<app-circle .name="a"></app-circle>'));
    expect(registry.has('app-circle')).toBe(true);
    expect(registry.propsOf!('app-circle')).toEqual([
      { name: 'name', required: true },
      { name: 'tone', required: false },
    ]);
  });

  it('and the two the GRAPH alone can answer: who hydrates, and who writes what', () => {
    // `app-circle` as written declares no signal, no handler and no `@client`, so nothing of
    // it ever comes alive — which is exactly what `FUD0202` is decided on (BUG-24 §4.9).
    const registry = graphRegistry(graphOf('<app-circle .name="a"></app-circle>'));
    expect(registry.hydratable!('app-circle')).toBe(false);
    expect(registry.writes!('app-circle', 'name')).toBe(false);
  });

  it('answers `undefined` — never a guess — for a tag it never reached', () => {
    const registry = graphRegistry(graphOf('<div></div>'));
    expect(registry.has('app-other')).toBe(false);
    expect(registry.propsOf!('app-other')).toBeUndefined();
    expect(registry.hydratable!('app-other')).toBeUndefined();
    expect(registry.writes!('app-other', 'name')).toBeUndefined();
  });

  it('a component with no `props<T>()` declares no props at all', () => {
    const bare = component('app-circle', '', '<b>hi</b>');
    expect(graphRegistry(graphOf('<app-circle></app-circle>', bare)).propsOf!('app-circle')).toEqual(
      [],
    );
  });
});

describe('contractDiagnostics — what the build still owes the editor', () => {
  it('no longer reports the contract of a child: TypeScript does, in both (SDD-35 §4.7)', () => {
    // The required prop nobody passed, the prop the child does not declare and the slot it does
    // not open were FUD0197–FUD0199. They are now cases of the parity corpus, with the TS code
    // that replaced them (language-server/test/acceptance/parity.test.ts).
    expect(contractDiagnostics(graphOf('<app-circle></app-circle>'))).toEqual([]);
    expect(contractDiagnostics(graphOf('<app-circle .name="a" .colour="red"></app-circle>'))).toEqual([]);
    expect(contractDiagnostics(graphOf('<app-circle .name="a"><div slot="nope"></div></app-circle>'))).toEqual([]);
  });

  it('says nothing about a host that honours the contract', () => {
    const ok = graphOf('<app-circle .name="a"><div slot="PEPITO"></div></app-circle>');
    expect(contractDiagnostics(ok)).toEqual([]);
  });

  it('a name the file DECLARES is read like the literal it aliases (criterion 19)', () => {
    // The alias is in the same `@code`, so the file proves what it declares and the contract
    // is as knowable as if it had been written inline.
    const named = component(
      'app-circle',
      '@code {\n  type P = { name: string };\n  const { name } = props<P>();\n}\n',
      '<b>@name</b>',
    );
    expect(graphRegistry(graphOf('<app-circle></app-circle>', named)).propsOf!('app-circle')).toEqual([
      { name: 'name', required: true },
    ]);
  });

  it('a type from ANOTHER file proves nothing, so nothing is required (criterion 19)', () => {
    // Nothing here can be resolved without leaving the file, and «I cannot know» has to keep
    // meaning silence: a required prop invented from a name is a red file the author cannot fix.
    const imported = component(
      'app-circle',
      "@code {\n  import type { P } from './p';\n\n  const { name } = props<P>();\n}\n",
      '<b>@name</b>',
    );
    expect(graphRegistry(graphOf('<app-circle></app-circle>', imported)).propsOf!('app-circle')).toEqual([
      { name: 'name', required: false },
    ]);
  });

  it('FUD0161 over the body of a `<script>` in a block, which is the build half of decision 129', () => {
    // The rule needs no registry — it is here because this is the build's only door to it.
    // Served by the semantic pass alone it would be a rule `pnpm build` never enforced, which
    // is the same crack BUG-23 closed for `FUD0291` and SDD-37 for `FUD0667`, in reverse.
    const found = contractDiagnostics(
      graphOf('<app-circle .name="a"></app-circle>@if (true) {\n<script>alert(1)</script>\n}'),
    );
    expect(found.map((d) => d.code)).toEqual(['FUD0161']);
    // Outside every block, a page runs it inline (finding 50).
    expect(contractDiagnostics(graphOf('<app-circle .name="a"></app-circle><script>alert(1)</script>'))).toEqual([]);
  });

  it('and not over the `src` form, which is how script is meant to reach a page', () => {
    expect(
      contractDiagnostics(
        graphOf('<app-circle .name="a"></app-circle><script src="/probe.js"></script>'),
      ),
    ).toEqual([]);
  });
});
