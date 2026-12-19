import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers / in English with the headline and the two ways in', async () => {
  const page = await visit('/');
  expect(page.status).toBe(200);
  expect(page.document.documentElement.lang).toBe('en');
  expect(page.document.querySelector('h1')?.textContent).toBe('A framework designed to disappear.');
  expect(page.document.querySelector('a.start')?.getAttribute('href')).toBe('/docs/getting-started');
  expect(page.document.querySelector('ui-command')).not.toBeNull();
});

test('answers /es in Spanish, the code note included', async () => {
  const page = await visit('/es');
  expect(page.status).toBe(200);
  expect(page.document.documentElement.lang).toBe('es');
  expect(page.document.querySelector('h1')?.textContent).toBe('Un framework diseñado para desaparecer.');
  expect(page.document.querySelector('a.start')?.getAttribute('href')).toBe('/es/docs/getting-started');
  expect(page.document.querySelector('.pane-note')?.textContent).toBe('Simplificado. El contador se activa con la primera interacción.');
});

test('each figure under the headline links to the block that proves it', async () => {
  const page = await visit('/');
  const targets = [...page.document.querySelectorAll('.proofs a')].map((a) => a.getAttribute('href'));
  expect(targets).toEqual(['#performance', '#standard', '#standard', '#security', '#polyglot']);
  for (const target of targets) {
    expect(page.document.querySelector(String(target))?.tagName).toBe('H2');
  }
});

test('the blocks: the standard, the LLM, performance, security, and what Fudic will stop sending', async () => {
  const page = await visit('/');
  const ids = [...page.document.querySelectorAll('.block h2')].map((h) => h.id);
  expect(ids).toEqual(['standard', 'llm', 'performance', 'security', 'sunset']);
});
