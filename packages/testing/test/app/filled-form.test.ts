import { describe, expect, test } from 'vitest';
import { mount, visit } from '../../src/index.js';
import * as XFicha from './src/components/x-ficha.fud';

const input = (name: string) => document.body.querySelector('x-ficha, x-ficha-of')!.shadowRoot!.querySelector<HTMLInputElement>(`[aria-label="${name}"]`)!;

describe('a page that arrives with its form filled', () => {
  test('its component has the values, before and after it comes up', async () => {
    const page = await visit('/ficha/Ana');
    expect(document.querySelector('h1')).toHaveTextContent('Ana');
    expect([input('Name').value, input('Tone').value, input('Size').value]).toEqual(['Ana', 'loud', '7']);
    await page.type(input('Tone'), 'er');
    expect([input('Name').value, input('Tone').value, input('Size').value]).toEqual(['Ana', 'louder', '7']);
  });

  test('a password goes neither in the field nor in the page', async () => {
    const page = await visit('/ficha/Ana');
    expect(page.document.documentElement.innerHTML).not.toContain('secret');
    await page.type(input('Key'), 'x');
    expect(input('Key').value).toBe('x');
  });

  test('another page, and a component alone, do not see them', async () => {
    await visit('/ficha/Eva');
    expect(input('Name').value).toBe('Eva');
    const t = await mount(XFicha);
    expect(t.getByLabelText('Name')).toHaveValue('Nobody');
    await t.type(t.getByLabelText('Tone'), '!');
    expect(t.getByLabelText('Name')).toHaveValue('Nobody');
  });

  test('a part of the page that arrives later has them too', async () => {
    const page = await visit('/ficha/partes');
    await page.type(input('Tone'), 'er');
    expect([input('Name').value, input('Tone').value]).toEqual(['Late', 'louder']);
  });

  test('a component that fills it with a prop', async () => {
    const page = await visit('/ficha/de');
    expect([input('Name').value, input('Tone').value]).toEqual(['Prop', 'calm']);
    await page.type(input('Tone'), 'er');
    expect([input('Name').value, input('Tone').value]).toEqual(['Prop', 'calmer']);
  });
});
