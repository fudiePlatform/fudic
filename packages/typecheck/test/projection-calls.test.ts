/**
 * What the projection's own calls ask, said in the author's words (hallazgos 58 and 64): a
 * required prop that is missing (`FUD1154`), a slot that does not exist (`FUD1155`), a signal
 * painted without its call (`FUD1156`) and an element read by the view (`FUD1157`) — each on
 * the text the author wrote, and TypeScript, whose error names `$Missing`, `$Slots` or
 * `$Scalar`, silent under it. And a narrowed `never` is not an operand of another type
 * (hallazgo 57).
 */

import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createProjectChecker, toPosix } from '../src/index.js';

const TSCONFIG = JSON.stringify({
  compilerOptions: { target: 'ES2024', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, lib: ['ES2024', 'DOM'] },
  include: ['**/*.ts', '**/*.fud'],
});

const CORE = `export interface Signal<T> { (): T; set(v: T): void }
export declare function signal<T>(v: T): Signal<T>;
`;

const ALERT = `@code {
  const { text, tone } = props<{ text: string; tone?: 'info' | 'danger' }>();
}
<app-alert>
  <template shadowrootmode="open">
    <p>@text @tone</p>
    <slot name="title"></slot>
    <slot name="footer"></slot>
  </template>
</app-alert>
`;

/** A component that uses `<app-alert>` and writes `markup` in its shadow root, with `code` in its `@code`. */
const user = (code: string, markup: string): string => `<link rel="component" href="./app-alert.fud">
@code {
  import { signal } from '@fudic/core';
  ${code}
}
<app-user>
  <template shadowrootmode="open">
${markup}
  </template>
</app-user>
`;

const CASES: Readonly<Record<string, string>> = {
  missing: user('', '<app-alert></app-alert>\n<app-alert .tone="info"></app-alert>\n<app-alert .text="hola"></app-alert>'),
  slot: user('', '<app-alert .text="x"><h2 slot="titel">t</h2><p slot="footer">f</p></app-alert>\n<div><b slot="nada">x</b></div>\n<app-alert .text="y"><i slot="">i</i></app-alert>'),
  signal: user('const count = signal(0);', '<output>@count</output> <output>@count()</output> <output>@(count)</output>'),
  ref: user('let dialog: HTMLDialogElement | null = null;', '<dialog ref="@dialog"></dialog>\n<p>@dialog</p>'),
  narrowed: user('const stock = 0;', '@if (stock === 0) { <p>none</p> } else if (stock < 5) { <p>few</p> }'),
};

function project(files: Readonly<Record<string, string>>): string {
  const root = toPosix(mkdtempSync(join(tmpdir(), 'fudic-calls-')));
  const all = {
    'tsconfig.json': TSCONFIG,
    'node_modules/@fudic/core/package.json': JSON.stringify({ name: '@fudic/core', types: 'index.d.ts' }),
    'node_modules/@fudic/core/index.d.ts': CORE,
    'src/components/app-alert.fud': ALERT,
    ...files,
  };
  for (const [relative, text] of Object.entries(all)) {
    const file = join(root, relative);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return root;
}

const ROOT = project(Object.fromEntries(Object.entries(CASES).map(([name, source]) => [`src/components/app-user-${name}.fud`, source])));
const report = createProjectChecker({ root: ROOT }).check();

/** Everything said of case `name`, as `CODE text`, in source order. */
function said(name: string): readonly string[] {
  const path = `${ROOT}/src/components/app-user-${name}.fud`;
  const source = CASES[name]!;
  return report.problems.filter((p) => p.file === path).map((p) => `${p.code} ${source.slice(p.span.start, p.span.end)}`);
}

/** The message of the first problem with `code` in case `name`. */
function message(name: string, code: string): string | undefined {
  const path = `${ROOT}/src/components/app-user-${name}.fud`;
  return report.problems.find((p) => p.file === path && p.code === code)?.message;
}

describe('the projection calls, in the author words', { timeout: 120_000 }, () => {
  it('a required prop that is missing is FUD1154 on the tag, and TypeScript says nothing of $Missing', () => {
    expect(said('missing')).toEqual(['FUD1154 app-alert', 'FUD1154 app-alert']);
    expect(message('missing', 'FUD1154')).toBe('<app-alert> needs the prop `text`');
  });

  it('a slot the parent does not have is FUD1155 on the name, with the ones it has', () => {
    expect(said('slot')).toEqual(['FUD1155 titel', 'FUD1155 nada']);
    expect(message('slot', 'FUD1155')).toBe('no slot "titel" in the component it goes into: its slots are "title", "footer"');
  });

  it('a signal painted without its call is FUD1156, bare and in parentheses', () => {
    expect(said('signal')).toEqual(['FUD1156 count', 'FUD1156 count']);
    expect(message('signal', 'FUD1156')).toBe('`count` is a signal: write `count()` to read its value');
  });

  it('an element read by the view is FUD1157 on the read, and its declaration is not FUD1153', () => {
    expect(said('ref')).toEqual(['FUD1157 dialog']);
  });

  it('a branch TypeScript narrowed to never is not FUD1152: only its TS2367 speaks', () => {
    expect(said('narrowed').filter((p) => !p.startsWith('TS'))).toEqual([]);
  });
});
