import { describe, expect, test } from 'vitest';
import { mount, visit } from '../../src/index.js';
import * as LPrecio from './src/components/l-precio.fud';

// An app with two locales (SDD-58 §4.6, SDD-71 §3.1): what a test imports, mounts and visits is
// compiled for the first, under its tag. With one locale nothing is tagged, and the other
// projects of this package are that case.
describe('an app with two locales', () => {
  test('a mounted component is the first locale\'s, and repaints in it', async () => {
    const t = await mount(LPrecio);
    expect(t.root.querySelector('output')!.textContent).toBe('2,00 €');
    t.root.querySelector('button')!.click();
    await t.settled();
    expect(t.root.querySelector('output')!.textContent).toBe('3,00 €');
  });

  test('the first locale is served at the root: a page without a prefix is its page (finding 170)', async () => {
    const page = await visit('/contador');
    expect(page.status).toBe(200);
    expect(page.document.documentElement.lang).toBe('es');
    expect((await visit('/es/contador')).status).toBe(404);
    // What is no page in any locale is a 404.
    expect((await visit('/nada')).status).toBe(404);
    expect((await visit('/en/nada')).status).toBe(404);
  });

  test('a visited page hydrates its route and its components from that locale\'s modules', async () => {
    const page = await visit('/contador');
    expect(page.status).toBe(200);
    expect(page.document.documentElement.lang).toBe('es');
    await page.click(page.getByRole('button', { name: 'Sumar' }));
    expect(page.query('main > output')).toHaveTextContent('1');
  });

  // A browser loads each page with a registry of its own; a test file keeps one window for all its
  // visits, and each locale's module defines the same tag again (finding 148).
  test('one file visits both locales and a component of each repaints in its own', async () => {
    const es = await visit('/contador');
    const precio = (): Element => es.document.querySelector('l-precio')!;
    await es.click(precio().shadowRoot!.querySelector('button')!);
    expect(precio().shadowRoot!.querySelector('output')).toHaveTextContent('3,00 €');
    const en = await visit('/en/contador');
    await en.click(precio().shadowRoot!.querySelector('button')!);
    expect(precio().shadowRoot!.querySelector('output')).toHaveTextContent('€3.00');
    // And back: the first locale's module, already imported, defines the tag once more.
    const again = await visit('/contador');
    await again.click(precio().shadowRoot!.querySelector('button')!);
    expect(precio().shadowRoot!.querySelector('output')).toHaveTextContent('3,00 €');
  });
});
