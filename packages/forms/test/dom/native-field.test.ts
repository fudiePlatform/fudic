/**
 * @vitest-environment happy-dom
 *
 * A control-component used without `control=`: to its form it is the native field it holds. What
 * `ElementInternals` does with what it is told is the browser's; here, what it is told.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Controller } from '@fudic/core';
import { control, form as formOf, required } from '../../src/contract/index.js';
import { FudicFieldElement } from '../../src/field-element.js';

interface Told {
  value: unknown;
  valid: boolean;
  message: string | undefined;
}
const told = new WeakMap<HTMLElement, Told>();

HTMLElement.prototype.attachInternals = function attachInternals(this: HTMLElement): ElementInternals {
  const state: Told = { value: undefined, valid: true, message: undefined };
  told.set(this, state);
  const host = this;
  return {
    // A browser with the bridge has no list when it goes to a group: no label can name one.
    get labels() {
      return host.shadowRoot!.querySelector('fieldset') ? null : [];
    },
    form,
    setFormValue: (value: unknown) => {
      state.value = value;
    },
    setValidity: (flags: Partial<ValidityState>, message?: string) => {
      state.valid = message === undefined && Object.keys(flags).length === 0;
      state.message = message;
    },
  } as unknown as ElementInternals;
};

/** The form every host of a test is in. */
let form: HTMLFormElement | null = null;
let count = 0;
type Host = FudicFieldElement & { h(props: readonly unknown[]): void; c(props: readonly unknown[]): void };

/** A component whose shadow root holds `html`, with the element of id `f` as its field. */
function host(html: string, props: readonly unknown[] = [], attrs: Record<string, string> = { name: 'x' }) {
  const tag = `x-native-${count++}`;
  let updated: (field: Element) => void = () => {};
  customElements.define(
    tag,
    class extends FudicFieldElement {
      static override referenceTarget = 'f';
      static override messageTarget = html.includes('id="m"') ? 'm' : null;
      static c($props: readonly unknown[]): Controller {
        const shadow = $props[1] as ShadowRoot;
        return {
          c: () => {
            shadow.innerHTML = html;
          },
          h: () => {},
          u: () => updated(shadow.querySelector('#f')!),
          r: () => {},
        };
      }
    } as unknown as CustomElementConstructor,
  );
  const el = document.createElement(tag) as Host;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  document.body.append(el);
  el.c(props);
  const field = el.shadowRoot!.querySelector('#f') as HTMLInputElement;
  return {
    el,
    field,
    said: () => told.get(el)!,
    edit: (change: () => void, type = 'input') => {
      change();
      field.dispatchEvent(new Event(type, { bubbles: true, composed: type === 'input' }));
    },
    update: (change: (field: HTMLInputElement) => void) => {
      updated = change as (field: Element) => void;
      el.u([]);
    },
  };
}

beforeEach(() => {
  form = null;
  document.body.innerHTML = '';
});

describe('what its form receives', () => {
  it('its text, from the start and as it is edited', () => {
    const { el, field, said, edit } = host('<input id="f" value="Ana">');
    expect(said().value).toBe('Ana');
    edit(() => (field.value = 'Eva'));
    expect(said().value).toBe('Eva');
    expect(el.value).toBe('Eva');
  });

  it('a box, only when it is ticked', () => {
    const { el, field, said, edit } = host('<input id="f" type="checkbox" value="yes">');
    expect(said().value).toBeNull();
    expect(el.checked).toBe(false);
    edit(() => (field.checked = true), 'change');
    expect(said().value).toBe('yes');
    expect(el.checked).toBe(true);
  });

  it('several options, one by one under its name, and none without it', () => {
    const html = '<select id="f" multiple><option value="a" selected>A</option><option value="b">B</option><option value="c" selected>C</option></select>';
    expect((host(html).said().value as FormData).getAll('x')).toEqual(['a', 'c']);
    expect(host(html, [], {}).said().value).toBeNull();
    expect(host('<select id="f" multiple><option>A</option></select>').said().value).toBeNull();
  });

  it('its files', () => {
    const { field, said, edit } = host('<input id="f" type="file">');
    expect(said().value).toBeNull();
    const file = new File(['x'], 'a.txt');
    edit(() => Object.defineProperty(field, 'files', { value: [file] }), 'change');
    expect((said().value as FormData).getAll('x')).toHaveLength(1);
  });

  it('what a new prop has moved', () => {
    const { said, update } = host('<input id="f">');
    update((field) => (field.value = 'from the page'));
    expect(said().value).toBe('from the page');
  });
});

describe('whether it is valid', () => {
  it('as the browser says, with its own words', () => {
    const { field, said, edit } = host('<input id="f" required>');
    Object.defineProperty(field, 'validationMessage', { value: 'Fill it', configurable: true });
    edit(() => {});
    expect(said()).toMatchObject({ valid: false, message: 'Fill it' });
    edit(() => (field.value = 'x'));
    expect(said().valid).toBe(true);
  });

  it('a disabled one sends nothing and stops nobody, and gets back what it had', () => {
    const { el, field, said } = host('<input id="f" required value="">');
    el.formDisabledCallback(true);
    el.formDisabledCallback(true);
    expect(field.disabled).toBe(true);
    expect(said()).toMatchObject({ value: null, valid: true });
    el.formDisabledCallback(false);
    expect(field.disabled).toBe(false);
    expect(said().value).toBe('');
  });

  it('one its component had disabled stays so when the fieldset is enabled', () => {
    const { el, field } = host('<input id="f" disabled>');
    el.formDisabledCallback(true);
    el.formDisabledCallback(false);
    expect(field.disabled).toBe(true);
  });
});

describe('its error, where its author writes it', () => {
  const wrong = (before = '') => {
    form = document.createElement('form');
    form.innerHTML = `${before}<button><b></b></button><button type="button" id="other"></button>`;
    form.addEventListener('submit', (event) => event.preventDefault());
    document.body.append(form);
    const own = form;
    const one = host('<input id="f" required><p id="m"></p>');
    // The test DOM has no words of its own.
    Object.defineProperty(one.field, 'validationMessage', { get: () => (one.field.value === '' ? 'Fill it' : ''), configurable: true });
    const message = one.el.shadowRoot!.querySelector('#m')!;
    Object.defineProperty(own, 'elements', { value: [...own.querySelectorAll('input'), one.el] });
    Object.defineProperty(one.el, 'validity', { value: { valid: false } });
    const focus = vi.spyOn(one.el, 'focus');
    /** What the browser does with a press: the click, and then it tells each wrong field. */
    const send = (selector = 'button b') => {
      own.querySelector<HTMLElement>(selector)!.click();
      const invalid = new Event('invalid', { cancelable: true });
      one.el.dispatchEvent(invalid);
      return invalid;
    };
    return { ...one, send, focus, seen: () => [message.textContent, one.field.getAttribute('aria-invalid')] };
  };

  it('is not said while it is written for the first time, but on leaving it', () => {
    const { edit, seen } = wrong();
    edit(() => {});
    expect(seen()).toEqual(['', null]);
    edit(() => {}, 'change');
    expect(seen()).toEqual(['Fill it', 'true']);
  });

  it('is said on leaving it empty, as a field of a form of fudic', () => {
    const { field, seen } = wrong();
    field.dispatchEvent(new Event('focusout', { bubbles: true, composed: true }));
    expect(seen()).toEqual(['Fill it', 'true']);
  });

  it('is said when the form is sent, in place of the bubble, and goes away with the key that puts it right', async () => {
    const { field, edit, seen, send, focus } = wrong();
    expect(send().defaultPrevented).toBe(true);
    expect(seen()).toEqual(['Fill it', 'true']);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(focus).toHaveBeenCalledTimes(1);
    edit(() => (field.value = 'x'));
    expect(seen()).toEqual(['', null]);
  });

  it('is said too when the runtime repeats a send it had held', () => {
    const { el, seen } = wrong();
    form!.dispatchEvent(new Event('fud:send', { bubbles: true }));
    const invalid = new Event('invalid', { cancelable: true });
    el.dispatchEvent(invalid);
    expect(invalid.defaultPrevented).toBe(true);
    expect(seen()).toEqual(['Fill it', 'true']);
  });

  it('leaves the focus to a wrong field that comes before, and not to one that is right or out of use', async () => {
    const first = wrong('<input required>');
    Object.defineProperty(document.querySelector('form input'), 'validity', { value: { valid: false } });
    first.send();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(first.focus).not.toHaveBeenCalled();
    document.body.innerHTML = '';
    const second = wrong('<input>');
    Object.defineProperty(document.querySelector('form input'), 'willValidate', { value: false });
    second.send();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(second.focus).toHaveBeenCalledTimes(1);
  });

  it('is left to the browser when it is the page that asks', async () => {
    const { el, seen, send } = wrong();
    expect(send('#other').defaultPrevented).toBe(false);
    send();
    await new Promise((resolve) => setTimeout(resolve, 5));
    el.formResetCallback();
    const later = new Event('invalid', { cancelable: true });
    el.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
    expect(seen()).toEqual(['', null]);
  });

  it.each([
    ['reset', (el: Host) => el.formResetCallback()],
    ['disabled', (el: Host) => el.formDisabledCallback(true)],
  ])('goes away when it is %s', (_name, act) => {
    const { el, seen, send } = wrong();
    send();
    expect(seen()).toEqual(['Fill it', 'true']);
    act(el);
    expect(seen()).toEqual(['', null]);
  });

  it('is not said of a disabled field', () => {
    const { field, edit, seen } = wrong();
    field.disabled = true;
    edit(() => {}, 'change');
    expect(seen()).toEqual(['', null]);
  });

  it('leaves alone a mark the page has put', () => {
    const { field, edit } = wrong();
    field.setAttribute('aria-invalid', 'true');
    edit(() => (field.value = 'x'), 'change');
    expect(field.getAttribute('aria-invalid')).toBe('true');
  });
});

describe('a reset', () => {
  it.each([
    ['text', '<input id="f" value="Ana">', (f: HTMLInputElement) => (f.value = 'Eva'), 'Ana'],
    ['a textarea', '<textarea id="f">Ana</textarea>', (f: HTMLInputElement) => (f.value = 'Eva'), 'Ana'],
    ['a box', '<input id="f" type="checkbox" value="yes" checked>', (f: HTMLInputElement) => (f.checked = false), 'yes'],
    ['a list', '<select id="f"><option>A</option><option selected>B</option></select>', (f: HTMLInputElement) => (f.value = 'A'), 'B'],
    ['a list with none marked', '<select id="f"><option>A</option><option>B</option></select>', (f: HTMLInputElement) => (f.value = 'B'), 'A'],
  ])('puts back %s', (_name, html, change, before) => {
    const { el, field, said, edit } = host(html);
    edit(() => change(field), 'change');
    el.formResetCallback();
    expect(said().value).toBe(before);
  });

  it('puts back several options', () => {
    const { el, field, said, edit } = host('<select id="f" multiple><option selected>A</option><option>B</option></select>');
    const [a, b] = (field as unknown as HTMLSelectElement).options;
    edit(() => {
      a!.selected = false;
      b!.selected = true;
    }, 'change');
    el.formResetCallback();
    expect((said().value as FormData).getAll('x')).toEqual(['A']);
  });

  it('empties the files', () => {
    const { el, field } = host('<input id="f" type="file">');
    const set = vi.spyOn(field, 'value', 'set');
    el.formResetCallback();
    expect(set).toHaveBeenCalledWith('');
  });

  it('says that its files are gone', () => {
    const { el, field } = host('<input id="f" type="file">');
    const heard = vi.fn();
    field.addEventListener('fudic:files', heard);
    el.formResetCallback();
    expect(heard).toHaveBeenCalledOnce();
  });
});

describe('a field inside an `@if`', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

  it('that comes later is followed as if it had always been there', async () => {
    const { el, said } = host('<div id="place"></div><p id="m"></p>');
    expect(said().value).toBeUndefined();
    const place = el.shadowRoot!.querySelector('#place')!;
    place.innerHTML = '<input id="f" value="Ana">';
    await settle();
    expect(said().value).toBe('Ana');
    const heard = vi.fn();
    el.addEventListener('change', heard);
    const field = place.querySelector('input')!;
    field.value = 'Eva';
    for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
    expect(said().value).toBe('Eva');
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('that goes away sends nothing and stops nobody, and another takes its place', async () => {
    const { el, field, said } = host('<input id="f" type="checkbox" value="old" checked>');
    field.remove();
    await settle();
    expect(said()).toMatchObject({ value: null, valid: true });
    el.shadowRoot!.innerHTML = '<input id="f" type="checkbox" value="new">';
    await settle();
    el.click();
    expect(said().value).toBe('new');
    expect([field.checked, el.checked]).toEqual([true, true]);
  });

  it('with a control goes on answering to its form', async () => {
    const f = formOf({ a: control('kept') });
    const { el, field, said } = host('<input id="f">', [undefined, undefined, f.a]);
    field.remove();
    await settle();
    expect(said().value).toBe('kept');
    f.a.set('still');
    expect(said().value).toBe('still');
    expect(el.value).toBe('');
  });

  it('is counted too', async () => {
    const { el } = host('<div id="place"></div><data data-count="5"></data>');
    el.shadowRoot!.querySelector('#place')!.innerHTML = '<input id="f" value="Ana">';
    await settle();
    expect(el.shadowRoot!.querySelector('data')!.textContent).toBe('3 / 5');
  });
});

describe('a group of radios', () => {
  const GROUP = (attrs = '', one = '') =>
    `<fieldset id="f" ${attrs}><legend>Size</legend><input type="radio" name="r" value="s" ${one}><input type="radio" name="r" value="m"><input type="radio" name="r" value="l"></fieldset><p id="m"></p>`;
  const radios = (el: Host) => [...el.shadowRoot!.querySelectorAll('input')];
  /** What the user does: it is chosen, and says so. */
  const choose = (radio: HTMLInputElement) => {
    radio.checked = true;
    for (const type of ['input', 'change']) radio.dispatchEvent(new Event(type, { bubbles: true }));
  };

  it('sends the one chosen, whichever it is, and nothing with none', () => {
    const { el, said } = host(GROUP());
    expect([el.value, said().value]).toEqual(['', null]);
    const heard = vi.fn();
    el.addEventListener('change', heard);
    choose(radios(el)[2]!);
    expect([el.value, said().value]).toEqual(['l', 'l']);
    choose(radios(el)[1]!);
    expect([el.value, said().value]).toEqual(['m', 'm']);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('a reset goes back to the one it started with', () => {
    const { el, said } = host(GROUP('', 'checked'));
    choose(radios(el)[1]!);
    el.formResetCallback();
    expect(said().value).toBe('s');
    expect(radios(el).map((radio) => radio.checked)).toEqual([true, false, false]);
  });

  it('disabled, whole, sends nothing, and comes back as it was', () => {
    const { el, field, said } = host(GROUP('', 'checked'));
    el.formDisabledCallback(true);
    expect([field.disabled, said().value]).toEqual([true, null]);
    el.formDisabledCallback(false);
    expect([field.disabled, said().value]).toEqual([false, 's']);
  });

  it('with an option out of use, another speaks for the group', () => {
    const { el, said } = host(GROUP('', 'disabled'));
    const [first, second] = radios(el);
    for (const [radio, words] of [[first!, 'no'], [second!, 'Choose one']] as const) {
      Object.defineProperty(radio, 'validity', { value: { valid: false, valueMissing: true } });
      Object.defineProperty(radio, 'validationMessage', { value: words });
    }
    el.u([]);
    expect(said()).toMatchObject({ value: null, valid: false, message: 'Choose one' });
    for (const radio of radios(el)) radio.disabled = true;
    el.u([]);
    expect(said()).toMatchObject({ value: null, valid: true });
  });

  it('says that one is missing on the group, on leaving it and not on going through it', () => {
    const { el, field } = host(GROUP());
    const [first, second] = radios(el);
    Object.defineProperty(first!, 'validity', { value: { valid: false, valueMissing: true } });
    Object.defineProperty(first!, 'validationMessage', { value: 'Choose one' });
    first!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: second! }));
    expect(field.hasAttribute('aria-invalid')).toBe(false);
    first!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(el.shadowRoot!.querySelector('#m')!.textContent).toBe('Choose one');
    choose(second!);
    expect(field.hasAttribute('aria-invalid')).toBe(false);
  });

  it('with no option yet it says nothing, and hears the ones that come', () => {
    const { el, field, said, update } = host('<fieldset id="f"></fieldset>');
    expect(said()).toMatchObject({ value: null, valid: true });
    update((group) => (group.innerHTML = '<input type="radio" name="r" value="new">'));
    choose(field.querySelector('input')!);
    expect([el.value, said().value]).toEqual(['new', 'new']);
  });

  it('pressing its label of the page chooses nothing', () => {
    const { el } = host(GROUP());
    el.click();
    expect(el.value).toBe('');
  });
});

describe('the page', () => {
  it('hears its change, once', () => {
    const { el, field, edit } = host('<input id="f">');
    const heard = vi.fn();
    el.addEventListener('change', heard);
    edit(() => (field.value = 'x'), 'change');
    expect(heard).toHaveBeenCalledTimes(1);
    expect((heard.mock.calls[0]![0] as Event).target).toBe(el);
  });

  it('may move it: it goes on telling its form', () => {
    const { el, field, said, edit } = host('<input id="f">');
    const box = document.createElement('div');
    document.body.append(box);
    box.append(el);
    edit(() => (field.value = 'moved'));
    expect(said().value).toBe('moved');
    el.remove();
    edit(() => (field.value = 'gone'));
    expect(said().value).toBe('moved');
  });
});

describe('with a control', () => {
  it('the control decides, also when it comes later', () => {
    const f = formOf({ a: control('from the form', [required]) });
    const { el, field, said, edit } = host('<input id="f" value="native">');
    expect(said().value).toBe('native');
    el.u([undefined, undefined, f.a]);
    expect(said().value).toBe('from the form');
    edit(() => (field.value = 'typed'));
    expect(said().value).toBe('from the form');
    el.formResetCallback();
    expect(field.value).toBe('typed');
    el.formDisabledCallback(true);
    expect(field.disabled).toBe(true);
  });

  it('from the start, and after a move', () => {
    const f = formOf({ a: control('one') });
    const { el, said } = host('<input id="f">', [undefined, undefined, f.a]);
    const box = document.createElement('div');
    document.body.append(box);
    box.append(el);
    f.a.set('two');
    expect(said().value).toBe('two');
  });
});

it('one with no field in it is left alone', () => {
  const { el, said } = host('<div id="f"></div>');
  el.formResetCallback();
  el.formDisabledCallback(true);
  el.u([]);
  expect([el.value, el.checked, said().value]).toEqual(['', false, undefined]);
});

it('one whose author named no field is left alone too', () => {
  customElements.define(
    'x-unnamed',
    class extends FudicFieldElement {
      static c(): Controller {
        return { c: () => {}, h: () => {}, u: () => {}, r: () => {} };
      }
    } as unknown as CustomElementConstructor,
  );
  // Nor is one whose content has not come yet.
  const early = document.createElement(host('<input id="f">').el.localName) as Host;
  early.formDisabledCallback(true);
  expect(early.value).toBe('');
  const el = document.createElement('x-unnamed') as Host;
  document.body.append(el);
  el.c([]);
  expect([el.value, el.checked, told.get(el)!.value]).toEqual(['', false, undefined]);
});

describe('an Enter', () => {
  /** What an Enter in a field does to a form of `html`, whose elements the test DOM is told. */
  const press = async (html: string, own = '<input id="f">', init: KeyboardEventInit = {}, stop = false) => {
    form = document.createElement('form');
    form.innerHTML = html;
    document.body.append(form);
    const sent = vi.fn();
    form.requestSubmit = sent;
    for (const button of form.querySelectorAll('button, input[type=image]')) button.addEventListener('click', (event) => {
      event.preventDefault();
      sent(button.id);
    });
    const { el, field } = host(own);
    Object.defineProperty(form, 'elements', { value: [...form.querySelectorAll('input:not([type=image]), button'), el] });
    form.append(el);
    if (stop) document.body.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true, ...init }));
    await new Promise((resolve) => setTimeout(resolve, 5));
    return sent.mock.calls;
  };

  it('presses the button that sends the form', async () => {
    expect(await press('<input><button type="button" id="no"></button><button id="yes"></button>')).toEqual([['yes']]);
    expect(await press('<input><input type="image" id="image">')).toEqual([['image']]);
  });

  it('with no button, sends a form of one field, and no other', async () => {
    expect(await press('')).toEqual([[]]);
    expect(await press('<input>')).toEqual([]);
  });

  it('does nothing when the page takes it, in a text of several lines, or while a word is composed', async () => {
    expect(await press('', undefined, {}, true)).toEqual([]);
    expect(await press('', '<textarea id="f"></textarea>')).toEqual([]);
    expect(await press('', undefined, { isComposing: true })).toEqual([]);
    expect(await press('', undefined, { key: 'a' })).toEqual([]);
  });

  it('does nothing out of a form', async () => {
    const { field } = host('<input id="f">');
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(document.querySelector('form')).toBeNull();
  });
});

describe('what the page says once the form is sent', () => {
  const later = () => new Promise((resolve) => setTimeout(resolve, 5));
  /** Two fields in a form, the first one told second, and a button with the focus. */
  const page = () => {
    form = document.createElement('form');
    const button = document.createElement('button');
    document.body.append(form, button);
    const first = host('<input id="f">');
    const second = host('<input id="f">');
    form.append(first.el, second.el);
    Object.defineProperty(form, 'elements', { value: [first.el, second.el], configurable: true });
    const went: string[] = [];
    first.el.focus = () => void went.push('first');
    second.el.focus = () => void went.push('second');
    for (const { el } of [second, first]) el.formAssociatedCallback(form);
    button.focus();
    return { first, second, went, button, send: () => form!.dispatchEvent(new Event('submit')) };
  };
  const mark = (field: HTMLInputElement) => field.setAttribute('aria-invalid', 'true');

  it('takes the focus to the first field that is wrong, when it comes, and once', async () => {
    const { first, second, went, send } = page();
    send();
    await later();
    expect(went).toEqual([]);
    second.update(mark);
    first.update(mark);
    await later();
    expect(went).toEqual(['first']);
    first.update(mark);
    await later();
    expect(went).toEqual(['first']);
  });

  it('goes to a field of the page too, when the page marks it', async () => {
    const { first, second, send } = page();
    const own = document.createElement('input');
    form!.append(own);
    mark(own);
    Object.defineProperty(form, 'elements', { value: [first.el, own, second.el] });
    send();
    await later();
    expect(document.activeElement).toBe(own);
  });

  it('leaves the user where they are, if they have gone somewhere else', async () => {
    const { first, second, went, send } = page();
    send();
    await later();
    second.field.focus();
    first.update(mark);
    await later();
    first.update(mark);
    await later();
    expect(went).toEqual([]);
  });

  it('says nothing of a form it has left, nor of one of @fudic/forms, which does it itself', async () => {
    const { first, second, went, send } = page();
    first.el.formAssociatedCallback(null);
    second.el.formAssociatedCallback(null);
    expect(first.el.form).toBe(form);
    send();
    first.update(mark);
    const owned = host('<input id="f">', [formOf({ email: control('') }).email]);
    owned.el.formAssociatedCallback(form);
    send();
    first.update(mark);
    await later();
    expect(went).toEqual([]);
  });
});

describe('its own words', () => {
  it('replace the ones of the browser, and where there are none the browser says it', () => {
    const { field, said } = host('<input id="f"><p id="m" data-value-missing="Fill it in."></p>');
    expect(said().valid).toBe(true);
    const wrong = (flags: Partial<ValidityState>) => {
      Object.defineProperty(field, 'validity', { value: { valid: false, ...flags }, configurable: true });
      Object.defineProperty(field, 'validationMessage', { value: 'The browser.', configurable: true });
      field.dispatchEvent(new Event('input'));
      return said().message;
    };
    expect(wrong({ valueMissing: true })).toBe('Fill it in.');
    expect(wrong({ badInput: true })).toBe('The browser.');
    // What the code of the page says with `setCustomValidity` is no flaw of the browser's.
    expect(wrong({ customError: true })).toBe('The browser.');
  });
});

describe('what the page says is wrong with it', () => {
  const TAKEN = 'Ana has already booked.';
  /** A field whose view says `error` of it, as one of `@fudic/ui` does. */
  function told(error: string, more = '') {
    const page = host(`<input id="f" ${more} ${error === '' ? '' : 'aria-invalid="true"'}><p id="m">${error}</p>`);
    const place = page.el.shadowRoot!.querySelector('#m')!;
    // The view has its text there from the start, though it says nothing.
    const text = place.firstChild ?? place.appendChild(document.createTextNode(''));
    return {
      ...page,
      place,
      /** The view writes in the text it painted, wherever it is, and marks the field. */
      says: (next: string) => {
        page.update((field) => {
          text.textContent = next;
          if (next === '') field.removeAttribute('aria-invalid');
          else field.setAttribute('aria-invalid', 'true');
        });
      },
    };
  }

  it('is said until the field is edited, and another one is said too', () => {
    const { field, place, edit, says } = told(TAKEN);
    expect(place.textContent).toBe(TAKEN);
    edit(() => (field.value = 'E'));
    expect(place.childNodes).toHaveLength(0);
    expect(field.hasAttribute('aria-invalid')).toBe(false);
    edit(() => (field.value = 'Ev'));
    says('There is no room.');
    expect(place.textContent).toBe('There is no room.');
    expect(field.getAttribute('aria-invalid')).toBe('true');
  });

  it('goes away too when the view put its text there after the field was followed', () => {
    const { field, place, edit } = told(TAKEN);
    place.replaceChildren(document.createTextNode(TAKEN));
    edit(() => (field.value = 'E'));
    expect(place.textContent).toBe('');
  });

  it('the same one is said again once the page has taken it away', () => {
    const { field, place, edit, says } = told(TAKEN);
    edit(() => (field.value = 'E'));
    says('');
    expect(field.hasAttribute('aria-invalid')).toBe(false);
    says(TAKEN);
    expect(place.textContent).toBe(TAKEN);
  });

  it('something else of the field that changes does not bring it back', () => {
    const { field, place, edit, update } = told(TAKEN);
    edit(() => (field.value = 'E'));
    update(() => {});
    expect(place.textContent).toBe('');
  });

  it('counts again when the form is sent, and not after a reset', () => {
    form = document.createElement('form');
    const { el, field, place, edit } = told(TAKEN);
    el.formAssociatedCallback(form);
    form.dispatchEvent(new Event('submit'));
    expect(place.textContent).toBe(TAKEN);
    edit(() => (field.value = 'E'));
    form.dispatchEvent(new Event('submit'));
    expect(place.textContent).toBe(TAKEN);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    el.formResetCallback();
    expect(place.textContent).toBe('');
    form = null;
  });

  it('gives way to what the browser finds', () => {
    const { field, place } = told(TAKEN);
    Object.defineProperty(field, 'validity', { value: { valid: false, valueMissing: true }, configurable: true });
    Object.defineProperty(field, 'validationMessage', { value: 'Fill it in.', configurable: true });
    field.dispatchEvent(new Event('change'));
    expect(place.textContent).toBe('Fill it in.');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    // Put right, neither is said: the user has answered both.
    Object.defineProperty(field, 'validity', { value: { valid: true }, configurable: true });
    field.dispatchEvent(new Event('input'));
    expect(place.textContent).toBe('');
    expect(field.hasAttribute('aria-invalid')).toBe(false);
  });

  it('comes after what the browser found, and takes its place', () => {
    const { field, place, says } = told(TAKEN);
    says('');
    expect(place.textContent).toBe('');
    Object.defineProperty(field, 'validity', { value: { valid: false, valueMissing: true }, configurable: true });
    Object.defineProperty(field, 'validationMessage', { value: 'Fill it in.', configurable: true });
    field.dispatchEvent(new Event('change'));
    expect(place.textContent).toBe('Fill it in.');
    Object.defineProperty(field, 'validity', { value: { valid: true }, configurable: true });
    field.dispatchEvent(new Event('input'));
    says(TAKEN);
    expect(place.textContent).toBe(TAKEN);
    expect(field.getAttribute('aria-invalid')).toBe('true');
  });

  it('is the business of its form when it has a control', () => {
    const { el, place, says } = told(TAKEN);
    el.u([undefined, undefined, formOf({ a: control('') }).a]);
    says('There is no room.');
    expect(place.textContent).toBe('There is no room.');
  });
});

describe('how much of its limit is used', () => {
  const html = (value = 'Four') => `<input id="f" value="${value}"><i data-count="10"></i><p data-count-words="%n of %max characters"></p>`;
  const parts = (el: Host) => {
    const [shown, said] = ['[data-count]', '[data-count-words]'].map((it) => el.shadowRoot!.querySelector(it)!);
    return { shown: shown!, said: said! };
  };

  it('is shown as it is written, past the limit too', () => {
    const { el, field, edit } = host(html());
    const { shown } = parts(el);
    expect(shown.textContent).toBe('4 / 10');
    edit(() => (field.value = 'Twelve chars'));
    expect(shown.textContent).toBe('12 / 10');
    expect(shown.hasAttribute('data-over')).toBe(true);
    el.formResetCallback();
    expect(shown.textContent).toBe('4 / 10');
    expect(shown.hasAttribute('data-over')).toBe(false);
  });

  it('is told near the end, once the user stops, and not when it starts there', () => {
    vi.useFakeTimers();
    try {
      const { el, field, edit } = host(html('Nine char'));
      const { said } = parts(el);
      vi.runAllTimers();
      expect(said.textContent).toBe('');
      edit(() => (field.value = 'Ten charac'));
      expect(said.textContent).toBe('');
      edit(() => (field.value = 'Eleven char'));
      vi.advanceTimersByTime(1000);
      expect(said.textContent).toBe('11 of 10 characters');
      // The same length again is nothing new to tell.
      edit(() => (field.value = 'Eleven chat'));
      expect(vi.getTimerCount()).toBe(0);
      edit(() => (field.value = 'Few'));
      expect(said.textContent).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('follows its control, and nothing once it leaves the page', () => {
    const { email } = formOf({ email: control('Ana') });
    const { el } = host('<input id="f"><i data-count="10"></i>', [email]);
    const { shown } = parts(el);
    expect(shown.textContent).toBe('3 / 10');
    email.set('Marta');
    expect(shown.textContent).toBe('5 / 10');
    el.remove();
    email.set('X');
    expect(shown.textContent).toBe('5 / 10');
  });

  it('counts again when it comes back to the page', () => {
    const { el, field, edit } = host(html());
    el.remove();
    edit(() => (field.value = 'Five!'));
    expect(parts(el).shown.textContent).toBe('4 / 10');
    document.body.append(el);
    expect(parts(el).shown.textContent).toBe('5 / 10');
    edit(() => (field.value = 'Six!!!'));
    expect(parts(el).shown.textContent).toBe('6 / 10');
  });

  it('counts what it finds when it comes up over what the server painted', () => {
    const { el, field } = host(html());
    field.value = 'Seven!!';
    el.h([]);
    expect(parts(el).shown.textContent).toBe('7 / 10');
  });

  it('a control with nothing in it counts none', () => {
    const { el } = host('<input id="f"><i data-count="10"></i>', [formOf({ email: control<string | null>(null) }).email]);
    expect(parts(el).shown.textContent).toBe('0 / 10');
  });
});

describe('what is shown while it is empty', () => {
  const html = '<input id="f" type="date"><i data-example></i>';
  const state = (el: Host): string | null => el.shadowRoot!.querySelector('i')!.getAttribute('data-example');

  it('goes away as it is filled, and comes back as it is emptied, by the user or by a reset', () => {
    const { el, field, edit } = host(html);
    expect(state(el)).toBe('empty');
    edit(() => (field.value = '2027-01-15'));
    expect(state(el)).toBe('written');
    el.formResetCallback();
    expect(state(el)).toBe('empty');
  });

  it('is not shown over one that is half written, that has no value yet', () => {
    const { el, field, edit } = host(html);
    Object.defineProperty(field, 'validity', { value: { valid: false, badInput: true }, configurable: true });
    edit(() => {}, 'focusout');
    expect(state(el)).toBe('written');
  });

  it('follows its control', () => {
    const { day } = formOf({ day: control<Date | null>(null) });
    const { el } = host(html, [day]);
    expect(state(el)).toBe('empty');
    day.set(new Date('2027-01-15'));
    expect(state(el)).toBe('written');
  });
});

describe('a limit in the words of its author', () => {
  const said = (type: string, attrs: string): string => {
    const { el, field, edit } = host(`<input id="f" type="${type}" ${attrs}><p id="m" data-range-underflow="Not before %min." data-range-overflow="Not after %max."></p>`);
    const flaw = attrs.startsWith('min') ? 'rangeUnderflow' : 'rangeOverflow';
    Object.defineProperty(field, 'validity', { value: { valid: false, [flaw]: true }, configurable: true });
    edit(() => {}, 'change');
    return el.shadowRoot!.querySelector('#m')!.textContent!;
  };

  it('is said as it is read, in the language of the page', () => {
    document.documentElement.lang = 'es';
    expect(said('date', 'min="2027-01-15"')).toBe('Not before 15 de enero de 2027.');
    expect(said('month', 'max="2027-01"')).toBe('Not after enero de 2027.');
    expect(said('datetime-local', 'max="2027-01-15T18:30"')).toMatch(/^Not after 15 de enero de 2027.* 18:30\.$/u);
    document.documentElement.removeAttribute('lang');
    expect(said('date', 'min="2027-01-15"')).toContain('2027');
  });

  it('and as it is when it is not a day', () => {
    expect(said('time', 'min="18:30"')).toBe('Not before 18:30.');
    expect(said('number', 'max="10"')).toBe('Not after 10.');
  });
});

describe('a checkbox neither on nor off', () => {
  const painted = (): ReturnType<typeof host> => host('<input id="f" type="checkbox" data-indeterminate>');

  it('says it once it is up, and follows its mark', () => {
    const { el, field } = painted();
    expect(field.indeterminate).toBe(true);
    field.removeAttribute('data-indeterminate');
    el.u([]);
    expect(field.indeterminate).toBe(false);
    field.setAttribute('data-indeterminate', '');
    el.u([]);
    expect(field.indeterminate).toBe(true);
  });

  it('is what the user says once they press it, though the page paints it again', () => {
    const { el, field, edit } = painted();
    edit(() => {
      field.indeterminate = false;
      field.checked = true;
    }, 'change');
    expect(field.hasAttribute('data-indeterminate')).toBe(false);
    el.u([]);
    expect(field.indeterminate).toBe(false);
    expect(field.checked).toBe(true);
  });
});

describe('a press on the host, that a label of the page makes where there is no bridge', () => {
  it('presses its box, once', () => {
    const { el, field } = host('<input id="f" type="checkbox">');
    el.click();
    expect(field.checked).toBe(true);
    field.click();
    expect(field.checked).toBe(false);
  });

  it('is nothing to a field of text', () => {
    const { el, field } = host('<input id="f">');
    const pressed = vi.fn();
    field.addEventListener('click', pressed);
    el.click();
    expect(pressed).not.toHaveBeenCalled();
  });
});

describe('a slider', () => {
  const ONE = '<data data-shown="km"></data><p><input id="f" type="range" value="20"><input type="range" value="80" hidden></p>';
  const TWO = '<data data-shown=""></data><p><input id="f" type="range" value="20"><input type="range" value="80"></p>';
  const ends = (el: Host) => [...el.shadowRoot!.querySelectorAll('input')] as [HTMLInputElement, HTMLInputElement];
  const words = (el: Host): string | null => el.shadowRoot!.querySelector('data')!.textContent;

  it('says where it is, with its unit, and sends it', () => {
    const { el, field, said, edit } = host(ONE);
    expect([words(el), field.getAttribute('aria-valuetext'), said().value]).toEqual(['20 km', '20 km', '20']);
    edit(() => (field.value = '30'));
    expect([words(el), el.value, said().value]).toEqual(['30 km', '30', '30']);
    el.formResetCallback();
    expect([words(el), el.value, said().value]).toEqual(['20 km', '20', '20']);
  });

  it('with two ends, sends both under its name, in order, and a reset puts both back', () => {
    const { el, field, said, edit } = host(TWO);
    const sent = (): unknown => (said().value as FormData).getAll('x');
    expect([words(el), el.value, sent()]).toEqual(['20 – 80', '20,80', ['20', '80']]);
    edit(() => (field.value = '95'));
    expect([words(el), sent()]).toEqual(['80 – 80', ['80', '80']]);
    el.formResetCallback();
    expect([words(el), sent()]).toEqual(['20 – 80', ['20', '80']]);
  });

  it('is disabled whole', () => {
    const { el, said } = host(TWO);
    el.formDisabledCallback(true);
    expect([ends(el).map((end) => end.disabled), said().value]).toEqual([[true, true], null]);
    el.formDisabledCallback(false);
    expect(ends(el).map((end) => end.disabled)).toEqual([false, false]);
  });

  it('follows its control, and goes on when it is moved in the page', () => {
    const { at } = formOf({ at: control<readonly number[]>([30, 40]) });
    const { el } = host(TWO, [at]);
    expect(words(el)).toBe('30 – 40');
    document.body.append(el);
    at.set([1, 2]);
    expect(words(el)).toBe('1 – 2');
  });
});

describe('the palette beside the code of a colour', () => {
  const html = (code = '', palette = ''): string => `<input id="f" value="${code}"><input type="color" data-shown ${palette}>`;
  const palette = (el: Host) => el.shadowRoot!.querySelector<HTMLInputElement>('[data-shown]')!;

  it('shows the colour of the field, and says when there is none', () => {
    const { el, field, edit } = host(html('#A9472A'));
    expect([palette(el).value, palette(el).dataset['empty']]).toEqual(['#a9472a', 'false']);
    edit(() => (field.value = '#a94'));
    expect(palette(el).dataset['empty']).toBe('true');
    el.formResetCallback();
    expect([palette(el).value, palette(el).dataset['empty']]).toEqual(['#a9472a', 'false']);
  });

  it('is not there in a browser that has none, and makes it a text', () => {
    const { el } = host('<input id="f"><input type="text" data-shown>');
    expect([palette(el).hidden, palette(host(html()).el).hidden]).toEqual([true, false]);
  });

  it('keeps the one chosen before it came', () => {
    const early = vi.spyOn(HTMLInputElement.prototype, 'defaultValue', 'get').mockReturnValue('#a9472a');
    const { el, field, edit } = host(html('#a9472a', 'value="#00ff88"'));
    early.mockRestore();
    expect(palette(el).value).toBe('#00ff88');
    edit(() => (field.value = '#112233'));
    expect(palette(el).value).toBe('#112233');
  });
});

describe('a text written one character in each input', () => {
  const CELLS = (attrs = ''): string => `<fieldset id="f" data-cells="471" ${attrs}><input><input><input></fieldset><p id="m" data-value-missing="Write it." data-too-short="Not whole."></p>`;
  const cells = (el: Host) => [...el.shadowRoot!.querySelectorAll('input')];
  const write = (el: Host, at: number, text: string): void => {
    cells(el)[at]!.value = text;
    cells(el)[at]!.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('starts with its text, is sent whole, and a reset goes back to it', () => {
    const { el, said } = host(CELLS());
    expect([el.value, said().value]).toEqual(['471', '471']);
    write(el, 1, '9');
    expect([el.value, said().value]).toEqual(['491', '491']);
    el.formResetCallback();
    expect([el.value, said().value]).toEqual(['471', '471']);
  });

  it('half written it is too short, and empty it is missing when it is asked for', () => {
    const { el, said } = host(CELLS('data-required'));
    expect(said().valid).toBe(true);
    write(el, 2, '');
    expect(said()).toMatchObject({ valid: false, message: 'Not whole.' });
    write(el, 0, '');
    write(el, 1, '');
    expect(said()).toMatchObject({ valid: false, message: 'Write it.' });
  });

  it('out of use, it is not sent', () => {
    expect(host(CELLS('disabled')).said().value).toBeNull();
  });
});

describe('a group where several can be chosen', () => {
  const BOXES = (attrs = '', first = '', second = ''): string =>
    `<fieldset id="f" data-choices ${attrs}><input type="checkbox" value="a" ${first}><input type="checkbox" value="b" ${second}><input type="checkbox" value="c"></fieldset><p id="m"></p>`;
  const boxes = (el: Host) => [...el.shadowRoot!.querySelectorAll('input')];
  const press = (box: HTMLInputElement, on = true): void => {
    box.checked = on;
    for (const type of ['input', 'change']) box.dispatchEvent(new Event(type, { bubbles: true }));
  };
  const sent = (value: unknown): unknown => (value as FormData | null)?.getAll('x');

  it('sends each one under its name, nothing with none, and a reset puts them back', () => {
    const { el, said } = host(BOXES('', 'checked'));
    press(boxes(el)[2]!);
    expect([el.value, sent(said().value)]).toEqual(['a,c', ['a', 'c']]);
    press(boxes(el)[0]!, false);
    press(boxes(el)[2]!, false);
    expect([el.value, said().value]).toEqual(['', null]);
    el.formResetCallback();
    expect(sent(said().value)).toEqual(['a']);
  });

  it('a reset is told in the group, once what it holds is back', () => {
    const { el, field } = host(BOXES('', 'checked'));
    press(boxes(el)[2]!);
    const held: string[] = [];
    field.addEventListener('fudic:choices', () => held.push(el.value));
    el.formResetCallback();
    expect(held).toEqual(['a']);
  });

  it('asks for one at least, in the words of its author or in the ones of the browser', () => {
    const native = vi.spyOn(HTMLInputElement.prototype, 'validationMessage', 'get').mockReturnValue('Tick it');
    const { el, field, said } = host(BOXES('data-required'));
    expect(said()).toMatchObject({ valid: false, message: 'Tick it' });
    boxes(el)[0]!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(field.getAttribute('aria-invalid')).toBe('true');
    press(boxes(el)[1]!);
    expect(said().valid).toBe(true);
    expect(field.hasAttribute('aria-invalid')).toBe(false);
    native.mockRestore();
  });

  it('with as many as it takes, the rest go off, and come back when one is left', () => {
    const { el, field } = host(BOXES('data-most="1"', '', 'disabled'));
    const off = (): boolean[] => boxes(el).map((box) => box.disabled);
    expect(off()).toEqual([false, true, false]);
    press(boxes(el)[0]!);
    expect(off()).toEqual([false, true, true]);
    press(boxes(el)[0]!, false);
    // The one its author put out of use stays so.
    expect(off()).toEqual([false, true, false]);
    press(boxes(el)[0]!);
    field.removeAttribute('data-most');
    el.u([]);
    expect(off()).toEqual([false, true, false]);
  });

  it('counts the ones of its control', () => {
    const { it: node } = formOf({ it: control<readonly string[]>(['a']) });
    const { el } = host(BOXES('data-most="1"'), [node]);
    expect(boxes(el).map((box) => box.disabled)).toEqual([false, true, true]);
    node.set([]);
    expect(boxes(el).map((box) => box.disabled)).toEqual([false, false, false]);
  });
});

describe('what is of no use at a limit', () => {
  it('goes off there, and not when it is empty', () => {
    const { el, field, edit } = host('<input id="f" type="number" value="1"><b data-off-at="1"></b><i data-off-at="3"></i>');
    const off = (): boolean[] => ['b', 'i'].map((tag) => el.shadowRoot!.querySelector<HTMLElement>(tag)!.inert);
    expect(off()).toEqual([true, false]);
    edit(() => (field.value = '3'));
    expect(off()).toEqual([false, true]);
    edit(() => (field.value = ''));
    expect(off()).toEqual([false, false]);
  });
});

describe('a field inside another one', () => {
  // happy-dom connects it before its upgrade runs the constructor.
  it('connected or taken out before it is built, it does nothing', () => {
    class Inner extends FudicFieldElement {}
    const bare = Object.create(Inner.prototype) as Inner;
    expect(() => Inner.prototype.connectedCallback.call(bare)).not.toThrow();
    expect(() => Inner.prototype.disconnectedCallback.call(bare)).not.toThrow();
  });
});
