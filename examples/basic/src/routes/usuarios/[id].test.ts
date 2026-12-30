import { afterEach, describe, expect, test, vi } from 'vitest';
import { visit } from '@fudic/testing';
import { allPeople, updatePerson } from '../../data/people';

// The two ways a page arrives with its form filled: `load` returns the form, or it returns the
// person and the page gives it to the form. They look and work the same.

const field = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!;
const shown = () => [field('nombre').value, field('email').value, field('edad').value, field('activo').checked, field('notas').value];

const [ana, luis] = allPeople().map((p) => ({ ...p })) as [ReturnType<typeof allPeople>[number], ReturnType<typeof allPeople>[number]];
afterEach(() => {
  updatePerson(1, ana);
  updatePerson(2, luis);
  vi.restoreAllMocks();
});

describe.each([
  ['load returns the form', ''],
  ['the page gives it the data', '/datos'],
])('%s', (_way, end) => {
  test('each person arrives in the form, and never the one before', async () => {
    await visit(`/usuarios/1${end}`);
    expect(shown()).toEqual(['Ana', 'ana@fudic.dev', '34', true, '']);
    await visit(`/usuarios/2${end}`);
    expect(shown()).toEqual(['Luis', 'luis@fudic.dev', '41', false, '']);
  });

  test('what is typed is saved with the rest as it arrived, and it goes back to the list', async () => {
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
    const page = await visit(`/usuarios/1${end}`);
    await page.type(field('notas'), 'Llama por las tardes');
    await page.click(page.getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() => {
      expect(assign).toHaveBeenCalledWith('/usuarios');
    });
    expect(allPeople()[0]).toEqual({ ...ana, notes: 'Llama por las tardes' });
  });

  test('what is wrong stays in the page', async () => {
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
    const page = await visit(`/usuarios/1${end}`);
    await page.clear(field('nombre'));
    await page.click(page.getByRole('button', { name: 'Guardar' }));
    expect(document.body).toHaveTextContent('Escribe el nombre.');
    expect(assign).not.toHaveBeenCalled();
    expect(allPeople()[0]).toEqual(ana);
  });

  test('somebody who is not there is a 404', async () => {
    expect((await visit(`/usuarios/99${end}`)).status).toBe(404);
  });
});
