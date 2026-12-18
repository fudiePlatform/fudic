import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/deploy/connectors/write, the menu marking it', async () => {
  const page = await visit('/es/docs/deploy/connectors/write');
  expect(page.status).toBe(200);
  expect(page.getByRole('heading', { level: 1 })).toHaveTextContent('Escribir un conector');
  expect(page.getByRole('link', { current: 'page' })).toHaveAttribute('href', '/es/docs/deploy/connectors/write');
});

/**
 * SDD-94 criterion 9: the code the page shows is the code of examples/connector-folder, the
 * connector the repository builds, tests and runs end to end. A block with `.path` is that file
 * whole; one marked `data-excerpt` is a piece of it, word for word.
 */
describe('the code of «Escribir un conector» is the example’s', () => {
  const PAGE = readFileSync(new URL('./write.fud', import.meta.url), 'utf8');
  const EXAMPLE = new URL('../../../../../../../../examples/connector-folder/', import.meta.url);

  /** The text a block shows: the page escapes `& < > { }` and doubles `@`. */
  const unescaped = (html: string): string =>
    html
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&#123;', '{')
      .replaceAll('&#125;', '}')
      .replaceAll('@@', '@')
      .replaceAll('&amp;', '&');

  // A block's `<pre>` says it is not to be translated: `<pre translate="no">`.
  const blocks = [...PAGE.matchAll(/<ui-code \.path="([^"]+)"( data-excerpt)?>\s*<pre translate="no"><code>([\s\S]*?)<\/code><\/pre>\s*<\/ui-code>/gu)].map(
    ([, path, excerpt, code]) => ({ path: path!, excerpt: excerpt !== undefined, code: unescaped(code!) }),
  );
  const file = (path: string): string => readFileSync(new URL(path, EXAMPLE), 'utf8');

  test('every block with a path is one of these; the others are commands to type', () => {
    expect(blocks.length).toBe(PAGE.split('<ui-code .path=').length - 1);
    for (const [, code] of PAGE.matchAll(/<ui-code>\s*<pre translate="no"><code>([\s\S]*?)<\/code><\/pre>/gu)) {
      for (const line of unescaped(code!).split('\n')) expect(line).toMatch(/^(?:pnpm|fudic|node|curl) /u);
    }
  });

  test('every file of the connector is on the page, whole', () => {
    const whole = blocks.filter((b) => !b.excerpt).map((b) => b.path);
    for (const path of [
      'package.json',
      'src/index.ts',
      'src/options.ts',
      'src/prepare.ts',
      'src/function-module.ts',
      'src/preview.ts',
      'src/deploy.ts',
      'src/scaffold.ts',
      'runtime/serve.mjs',
    ]) {
      expect(whole).toContain(path);
    }
  });

  test.each(blocks.filter((b) => !b.excerpt && b.path !== 'fudic.json').map((b) => [b.path, b]))('%s: the file whole', (path, block) => {
    expect(block.code).toBe(file(path).replace(/\r\n/gu, '\n').replace(/\n$/u, ''));
  });

  test.each(blocks.filter((b) => b.excerpt).map((b) => [b.path, b]))('%s: a piece of the file, word for word', (path, block) => {
    expect(file(path).replace(/\r\n/gu, '\n')).toContain(block.code);
  });

  test('fudic.json: the deploy of the demo app, as it is', () => {
    const blocksOf = blocks.filter((b) => b.path === 'fudic.json');
    expect(blocksOf).toHaveLength(1);
    const demo = JSON.parse(file('demo/fudic.json')) as { deploy: unknown };
    expect(JSON.parse(`{${blocksOf[0]!.code}}`)).toEqual({ deploy: demo.deploy });
  });
});
