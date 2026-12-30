/** What the user did in a field before anything was listening is said again. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { doneBefore, type Held } from '../../src/hydrate/before.js';
import { host, publish } from './_page.js';

const TYPES = ['focusin', 'input', 'change'];
let root: ShadowRoot;
let heard: string[];
const hear = (event: Event): void => {
  heard.push(`${event.type} ${(event.target as Element).id}`);
};

beforeEach(() => {
  publish();
  heard = [];
  root = host('x-field', 1).shadowRoot!;
  for (const type of TYPES) root.addEventListener(type, hear);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function paint<T extends Element = HTMLInputElement>(html: string): T {
  root.innerHTML = html;
  return root.querySelector<T>('#f')!;
}
const say = (held: readonly Held[] = []): readonly string[] => {
  doneBefore(document, held)();
  return heard;
};
const BOTH = ['input f', 'change f'];

describe('a field says what it holds', () => {
  it.each([
    ['text', '<input id="f" value="Ana">', (f: HTMLInputElement) => void (f.value = 'Eva')],
    ['a date', '<input id="f" type="date">', (f: HTMLInputElement) => void (f.value = '2999-01-01')],
    ['a checkbox', '<input id="f" type="checkbox" checked>', (f: HTMLInputElement) => void (f.checked = false)],
    ['a radio', '<input id="f" type="radio" name="r"><input id="g" type="radio" name="r" checked>', (f: HTMLInputElement) => void (f.checked = true)],
  ])('%s', (_, html, edit) => {
    edit(paint(html));
    expect(say()).toEqual(BOTH);
  });

  it('a textarea', () => {
    paint<HTMLTextAreaElement>('<textarea id="f">one</textarea>').value = 'two';
    expect(say()).toEqual(BOTH);
  });

  it('a file', () => {
    Object.defineProperty(paint('<input id="f" type="file">'), 'files', { value: [new File([], 'a.txt')] });
    expect(say()).toEqual(BOTH);
  });

  it('a select, with an option marked and with none', () => {
    paint<HTMLSelectElement>('<select id="f"><option>a</option><option selected>b</option></select>').value = 'a';
    say();
    paint<HTMLSelectElement>('<select id="f"><option>a</option><option>b</option></select>').value = 'b';
    expect(say()).toEqual([...BOTH, ...BOTH]);
  });

  it('a select of several', () => {
    paint<HTMLSelectElement>('<select id="f" multiple><option>a</option><option>b</option></select>').options[1]!.selected = true;
    expect(say()).toEqual(BOTH);
  });
});

describe('a field nobody touched says nothing', () => {
  it.each([
    '<input id="f" value="Ana">',
    '<input id="f" type="range" min="2" max="8">',
    '<input id="f" type="checkbox" checked>',
    '<input id="f" type="radio" checked>',
    '<input id="f" type="file">',
    '<input id="f" type="hidden" value="1">',
    '<textarea id="f">one</textarea>',
    '<select id="f"><option disabled>a</option><option selected>b</option></select>',
    '<select id="f"><option>a</option><option>b</option></select>',
    '<select id="f"></select>',
    '<select id="f" multiple><option selected>a</option><option>b</option></select>',
  ])('%s', (html) => {
    paint(html);
    expect(say()).toEqual([]);
  });

  it('nor one outside every component', () => {
    document.body.insertAdjacentHTML('beforeend', '<input id="out">');
    const out = document.querySelector<HTMLInputElement>('#out')!;
    out.value = 'x';
    out.focus();
    for (const type of TYPES) out.addEventListener(type, hear);
    heard = [];
    expect(say()).toEqual([]);
  });
});

describe('the focus', () => {
  const focus = (field: HTMLElement): void => {
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(root.host);
    vi.spyOn(root, 'activeElement', 'get').mockReturnValue(field);
  };

  it('is said first, and the change of who is still writing is left to the browser', () => {
    const field = paint('<input id="f">');
    field.value = 'x';
    focus(field);
    expect(say()).toEqual(['focusin f', 'input f']);
  });

  it('a date with the focus has already changed', () => {
    const field = paint('<input id="f" type="date">');
    field.value = '2999-01-01';
    focus(field);
    expect(say()).toEqual(['focusin f', ...BOTH]);
  });

  it('on nothing says nothing', () => {
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(null);
    expect(say()).toEqual([]);
  });

  it('what is already held is not said twice', () => {
    const field = paint('<input id="f">');
    field.value = 'x';
    focus(field);
    expect(say([['focusin', field], ['input', field]])).toEqual([]);
  });
});
