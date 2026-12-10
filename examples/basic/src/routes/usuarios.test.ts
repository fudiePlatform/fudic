import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { task } from '@fudic/core';
import { ValidationError } from '@fudic/http';
import { respondProblem, visit, type DataOf, type VisitOptions } from '@fudic/testing';
import { avatar, crash, exportar, login, search } from 'fudic:routes/usuarios';

// SDD-68 §6, criteria 11, 15–17 and 19, on the page itself: its `load`, its functions and their
// chain (`auth`, `error-pages`) run on the in-memory server. A mutation does not make the page
// ask for its data (SDD-70): the table puts its own signal right. A function that names the
// page in `invalidates` (`login`, `logout`) does, and asks that same server for
// `/_fudic/data/usuarios`.

// The people table, mocked so every test starts from the same three rows: the real one is
// module state, and a `remove` in one test would be missing from the next.
const people = vi.hoisted(() => {
  type Person = { id: number; name: string; email: string; age: number; active: boolean; notes: string; avatar: boolean };
  const table: Person[] = [];
  return {
    table,
    reset(): void {
      table.splice(
        0,
        table.length,
        { id: 1, name: 'Ana', email: 'ana@fudic.dev', age: 34, active: true, notes: '', avatar: false },
        { id: 2, name: 'Luis', email: 'luis@fudic.dev', age: 41, active: false, notes: '', avatar: false },
        { id: 3, name: 'Marta', email: 'marta@fudic.dev', age: 29, active: true, notes: '', avatar: false },
      );
    },
  };
});
vi.mock('../data/people', () => ({
  allPeople: () => people.table,
  addPerson: () => {
    throw new Error('not in these tests');
  },
  setActive: (id: number, active: boolean) => {
    const at = people.table.findIndex((p) => p.id === id);
    if (at === -1) return false;
    people.table[at] = { ...people.table[at]!, active };
    return true;
  },
  removePerson: (id: number) => {
    const at = people.table.findIndex((p) => p.id === id);
    if (at === -1) return false;
    people.table.splice(at, 1);
    return true;
  },
  emailTaken: async () => false,
}));

/** Every request the page makes, by method and path, in order. */
let requests: string[];
let reload: ReturnType<typeof vi.spyOn>;
let assign: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  people.reset();
  requests = [];
});
afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * Visit the page, sign in as Ana by the cookie `login` sets (the harness empties the jar between
 * tests), and start recording what it asks, and whether it reloads or navigates.
 */
async function usuarios(options: VisitOptions<DataOf<'/usuarios'>> = {}) {
  const page = await visit('/usuarios', options);
  if (options.fetch === undefined) await login({ user: 'ana' });
  const original = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const request = input instanceof Request ? input : new Request(new URL(String(input), location.href), init);
    requests.push(`${request.method} ${new URL(request.url).pathname}`);
    return original(request);
  });
  reload = vi.spyOn(location, 'reload').mockImplementation(() => undefined);
  assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
  return page;
}

const rows = (): HTMLTableRowElement[] => [...document.querySelectorAll('tbody tr')] as HTMLTableRowElement[];
const rowOf = (name: string): HTMLTableRowElement => rows().find((r) => r.cells[0]!.textContent === name)!;
const activeOf = (name: string): HTMLInputElement => rowOf(name).querySelector('input[type="checkbox"]')!;
/** The button of a row by its text: *Ver* and *Borrar* are both there (SDD-80). */
const buttonOf = (name: string, text: string): HTMLButtonElement =>
  [...rowOf(name).querySelectorAll('button')].find((b) => b.textContent === text)!;

describe('criterion 15: unticking «Activo» repaints the row without reloading', () => {
  test('saves, asks for nothing else, and the row shows the new state', async () => {
    const page = await usuarios();
    const before = rows();
    // Marta, not Ana: the server refuses to switch Ana off (SDD-74 §4.6).
    const box = activeOf('Marta');
    expect(box.checked).toBe(true);
    // Focused as a click in a browser leaves it: the repaint must not take the focus away.
    box.focus();
    // And nothing in the table is taken out and put back: that is what would drop the focus.
    const churn: MutationRecord[] = [];
    const observer = new MutationObserver((records) => void churn.push(...records));
    observer.observe(document.querySelector('tbody')!, { childList: true });

    await page.click(box);
    observer.disconnect();
    expect(churn).toEqual([]);

    expect(people.table.find((p) => p.id === 3)!.active).toBe(false);
    // The save and nothing more: a mutation does not make the page ask for its data (SDD-70).
    expect(requests.filter((r) => r.startsWith('PUT '))).toHaveLength(1);
    expect(requests.filter((r) => r.startsWith('GET /_fudic/data/'))).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    // The same rows, the same box, still focused: nothing was rebuilt, nothing reloaded.
    expect(rows()).toEqual(before);
    expect(activeOf('Marta')).toBe(box);
    expect(box.checked).toBe(false);
    expect(document.activeElement).toBe(box);
  });

  // `error-pages` takes the page away on any other failure, and that call never comes back: a
  // 422 is the one refusal that reaches the task.
  test('a save the server refuses with a 422 puts the box back as it was', async () => {
    const page = await usuarios();
    const original = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation((input, init) => {
      const request = input instanceof Request ? input : new Request(new URL(String(input), location.href), init);
      if (request.method !== 'PUT') return original(request);
      const problem = { status: 422, title: 'Unprocessable', errors: { active: ['no'] } };
      return Promise.resolve(
        new Response(JSON.stringify(problem), { status: 422, headers: { 'content-type': 'application/problem+json' } }),
      );
    });
    await page.click(activeOf('Luis'));
    expect(people.table.find((p) => p.id === 2)!.active).toBe(false);
    await vi.waitFor(() => expect(activeOf('Luis').checked).toBe(false));
    expect(reload).not.toHaveBeenCalled();
  });
});

/** The alert under the table: what the server said when a call kept its error on the page. */
const alert = (): string => (document.querySelector('[role="alert"]')?.textContent ?? '').trim();

/** Answer the PUTs of `save` by the order they arrive: `fail(n)` says whether the n-th (from 1) gets a 409. */
function failingSaves(fail: (n: number) => boolean): void {
  const original = vi.mocked(globalThis.fetch).getMockImplementation()!;
  let n = 0;
  vi.mocked(globalThis.fetch).mockImplementation((input, init) => {
    const request = input instanceof Request ? input : new Request(new URL(String(input), location.href), init);
    if (request.method !== 'PUT') return original(request);
    n += 1;
    if (!fail(n)) return original(request);
    requests.push(`${request.method} ${new URL(request.url).pathname}`);
    const problem = { status: 409, title: 'Conflict', detail: 'No se pudo guardar.' };
    return Promise.resolve(new Response(JSON.stringify(problem), { status: 409, headers: { 'content-type': 'application/problem+json' } }));
  });
}

describe('SDD-74 criterion 12: the error stays on the page', () => {
  test('unticking Ana: the page does not navigate, says why, and the box goes back to ticked', async () => {
    const page = await usuarios();
    expect(alert()).toBe('');
    const box = activeOf('Ana');
    await page.click(box);
    await vi.waitFor(() => expect(alert()).toBe('A Ana no se la puede desactivar.'));
    expect(assign).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(people.table.find((p) => p.id === 1)!.active).toBe(true);
    expect(activeOf('Ana')).toBe(box);
    expect(box.checked).toBe(true);
  });

  test('the next save that goes through clears the alert', async () => {
    const page = await usuarios();
    await page.click(activeOf('Ana'));
    await vi.waitFor(() => expect(alert()).not.toBe(''));
    await page.click(activeOf('Marta'));
    await vi.waitFor(() => expect(alert()).toBe(''));
    expect(people.table.find((p) => p.id === 3)!.active).toBe(false);
  });

  test('a 404 the function does not keep still goes to error-pages', async () => {
    const page = await usuarios();
    const nadie = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Borrar a alguien que no existe')!;
    await page.click(nadie);
    await vi.waitFor(() => expect(assign).toHaveBeenCalled());
    expect(assign.mock.calls[0]![0]).toMatch(/\/404(\?|$)/u);
  });
});

describe('SDD-74 criterion 13: three quick clicks, the 2nd refused', () => {
  test('when they are done, the box and the server agree', async () => {
    await usuarios();
    failingSaves((n) => n === 2);
    const box = activeOf('Marta');
    expect(box.checked).toBe(true);
    // Three clicks before any answer: off, on, off — the 2nd (on) is refused.
    box.click();
    box.click();
    box.click();
    await vi.waitFor(() => expect(requests.filter((r) => r.startsWith('PUT '))).toHaveLength(3));
    await vi.waitFor(() => expect(activeOf('Marta').checked).toBe(people.table.find((p) => p.id === 3)!.active));
    expect(people.table.find((p) => p.id === 3)!.active).toBe(false);
    expect(activeOf('Marta').checked).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });

  test('and when the last one is the refused one, both say what the server kept', async () => {
    await usuarios();
    failingSaves((n) => n === 2);
    const box = activeOf('Luis');
    expect(box.checked).toBe(false);
    // On, then off refused: the server keeps Luis on.
    box.click();
    box.click();
    await vi.waitFor(() => expect(requests.filter((r) => r.startsWith('PUT '))).toHaveLength(2));
    await vi.waitFor(() => expect(alert()).toBe('No se pudo guardar.'));
    expect(people.table.find((p) => p.id === 2)!.active).toBe(true);
    expect(activeOf('Luis').checked).toBe(true);
  });
});

describe('SDD-74 criterion 14: a signal born of data takes the new data', () => {
  test('after «Entrar como Ana», personas is what the new data brings', async () => {
    const page = await usuarios();
    // The server changes behind the page's back: Luis on, Marta gone.
    people.table[1] = { ...people.table[1]!, active: true };
    people.table.splice(2, 1);
    const ana = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Entrar como Ana')!;
    await page.click(ana);
    expect(requests.filter((r) => r === 'GET /_fudic/data/usuarios')).toHaveLength(1);
    await vi.waitFor(() => expect(rows().map((r) => r.cells[0]!.textContent)).toEqual(['Ana', 'Luis']));
    expect(activeOf('Luis').checked).toBe(true);
  });
});

describe('criterion 16: «Borrar» takes the row out, and the others stay the same nodes', () => {
  test('removes Luis; Ana and Marta are the nodes they were, and nothing else is asked', async () => {
    const page = await usuarios();
    const ana = rowOf('Ana');
    const marta = rowOf('Marta');
    await page.click(buttonOf('Luis', 'Borrar'));
    expect(people.table.map((p) => p.name)).toEqual(['Ana', 'Marta']);
    expect(requests.filter((r) => r.startsWith('GET /_fudic/data/'))).toEqual([]);
    expect(rows()).toEqual([ana, marta]);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('SDD-80 criterion 24: two `click` in one row, each to its own handler', () => {
  const ficha = (): string => document.querySelector('.ficha')?.textContent ?? '';

  test('«Ver» paints the card of the row and calls nothing else', async () => {
    const page = await usuarios();
    const before = rows();
    await page.click(buttonOf('Luis', 'Ver'));
    expect(ficha()).toContain('Luis');
    // Not `borrar`, not `activar`: the table and the server are as they were.
    expect(people.table.map((p) => p.name)).toEqual(['Ana', 'Luis', 'Marta']);
    expect(requests.filter((r) => !r.startsWith('GET /_fudic/data/'))).toEqual([]);
    expect(rows()).toEqual(before);
  });

  test('«Borrar» calls only `borrar`, and the card of the row it took out goes with it', async () => {
    const page = await usuarios();
    await page.click(buttonOf('Luis', 'Ver'));
    await page.click(buttonOf('Luis', 'Borrar'));
    expect(people.table.map((p) => p.name)).toEqual(['Ana', 'Marta']);
    expect(requests.filter((r) => r.startsWith('PUT '))).toEqual([]);
    expect(document.querySelector('.ficha')).toBeNull();
  });
});

describe('a function that names the page in `invalidates` repaints it with its new data', () => {
  test('«Entrar como Luis» asks for the data once, and the page says who is in', async () => {
    const page = await usuarios();
    const who = (): string => document.querySelector('.quien')!.textContent ?? '';
    const luis = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Entrar como Luis')!;
    await page.click(luis);
    expect(requests.filter((r) => r === 'GET /_fudic/data/usuarios')).toHaveLength(1);
    await vi.waitFor(() => expect(who()).toBe('luis'));
    expect(reload).not.toHaveBeenCalled();
  });

  test('criterion 17: a data endpoint that fails reloads the document', async () => {
    const page = await usuarios();
    const original = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation((input, init) => {
      const request = input instanceof Request ? input : new Request(new URL(String(input), location.href), init);
      if (new URL(request.url).pathname.startsWith('/_fudic/data/')) {
        requests.push(`${request.method} ${new URL(request.url).pathname}`);
        return Promise.resolve(new Response('{"status":500,"title":"boom"}', { status: 500 }));
      }
      return original(request);
    });
    const salir = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Salir')!;
    await page.click(salir);
    expect(requests).toContain('GET /_fudic/data/usuarios');
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('criterion 11: error-pages decides before the task', () => {
  test('a 500 navigates to _error.fud, and the task never fails', async () => {
    await usuarios();
    const t = task(crash);
    void t.run();
    await vi.waitFor(() => expect(assign).toHaveBeenCalled());
    expect(assign.mock.calls[0]![0]).toMatch(/\/500(\?|$)/u);
    expect(t.state()).toBe('pending');
    expect(t.error()).toBeUndefined();
  });

  test('a 422 nobody keeps reaches the task as a ValidationError', async () => {
    // In the shape a server sends it: field, then rule, then what the rule said (`max-length 80`).
    const problem = { status: 422, title: 'Unprocessable', errors: { q: { maxLength: 80 } } };
    await usuarios({ fetch: () => respondProblem(search, problem) });
    const t = task(search);
    expect(await t.run({ q: 'ana' })).toEqual({ ok: false, status: 'failed', error: expect.any(ValidationError) });
    expect(t.message()).toBe((t.error() as Error).message);
    expect(t.state()).toBe('failed');
    expect(t.error()).toBeInstanceOf(ValidationError);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('criterion 19: what the page shows', () => {
  /** What a hanging server still holds: let go after each test, so the next one does not wait for it. */
  const holding: (() => void)[] = [];
  afterEach(() => {
    for (const release of holding.splice(0)) release();
  });

  /** A server that never answers, but lets go of a request when it is aborted. */
  function hanging(): { fetch: (request: Request) => Promise<Response>; seen: Request[] } {
    const seen: Request[] = [];
    return {
      seen,
      fetch: (request) => {
        seen.push(request);
        return new Promise<Response>((_resolve, reject) => {
          const abort = (): void => reject(new DOMException('aborted', 'AbortError'));
          request.signal.addEventListener('abort', abort);
          holding.push(abort);
        });
      },
    };
  }

  const status = (heading: string): string => {
    const h2 = [...document.querySelectorAll('h2')].find((h) => h.textContent === heading)!;
    return (h2.nextElementSibling!.querySelector('[role="status"]')!.textContent ?? '').trim();
  };

  test('typing searches, shows «Buscando…» meanwhile, and a new key aborts the old search', async () => {
    const server = hanging();
    await usuarios({ fetch: server.fetch });
    const input = document.querySelector('input[type="search"]') as HTMLInputElement;
    input.value = 'a';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(status('Buscar')).toBe('Buscando…'));
    input.value = 'an';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(server.seen).toHaveLength(2));
    expect(server.seen[0]!.signal.aborted).toBe(true);
    expect(server.seen[1]!.signal.aborted).toBe(false);
    expect(status('Buscar')).toBe('Buscando…');
  });

  test('the slow search shows «Buscando…», and «Cancelar» aborts it and says so', async () => {
    const server = hanging();
    await usuarios({ fetch: server.fetch });
    const [lenta, cancelar] = [...document.querySelectorAll('button')].filter((b) =>
      ['Búsqueda lenta (3 s)', 'Cancelar'].includes(b.textContent ?? ''),
    );
    lenta!.click();
    await vi.waitFor(() => expect(status('Búsqueda lenta')).toBe('Buscando…'));
    cancelar!.click();
    await vi.waitFor(() => expect(status('Búsqueda lenta')).toBe('Búsqueda cancelada.'));
    expect(server.seen).toHaveLength(1);
    expect(server.seen[0]!.signal.aborted).toBe(true);
  });

  test('a search that answers paints its people', async () => {
    const page = await usuarios();
    await page.type(page.getByRole('searchbox', { name: 'Buscar por nombre' }), 'mar');
    await vi.waitFor(() => expect(status('Buscar')).toBe(''));
    const h2 = [...document.querySelectorAll('h2')].find((h) => h.textContent === 'Buscar')!;
    expect([...h2.nextElementSibling!.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Marta — marta@fudic.dev',
    ]);
  });
});

describe('SDD-81 §4.5: the photo and the CSV are links', () => {
  test('nobody has a photo yet: `avatar` answers nothing, and the table paints no <img>', async () => {
    await usuarios();
    expect(await avatar({ id: 1 })).toBeUndefined();
    expect(document.querySelectorAll('tbody img')).toHaveLength(0);
    expect(avatar.url({ id: 1 })).toMatch(/^\/_fudic\/fn\/routes\/usuarios\/avatar\?id=1(&|$)/u);
  });

  test('«Exportar CSV» links to `exportar`, which gives the table as a file', async () => {
    await usuarios();
    const link = document.querySelector<HTMLAnchorElement>('a[download]')!;
    expect(link.getAttribute('href')).toBe(exportar.url());
    const csv = await exportar();
    expect([csv.name, csv.type.split(';')[0]]).toEqual(['personas.csv', 'text/csv']);
    expect((await csv.text()).split('\n').slice(0, 2)).toEqual(['id,name,email,age,active,notes', '1,Ana,ana@fudic.dev,34,true,']);
  });
});
