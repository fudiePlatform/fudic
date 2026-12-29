/**
 * A control-component comes up when it is touched, and when its form is sent: not on load. What
 * cannot wait is a name, a description or a `<fieldset>` that reaches it from outside, and a checkbox
 * neither on nor off.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { browserDom } from '@fudic/dom';
import { installHydration } from '../../src/hydrate/install.js';
import { signal } from '../../src/signal.js';
import { host, publish, START_NOW, TestRegistry, type PagePayload } from './_page.js';

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

let app: HTMLElement;

/** The page as published, with a chunk per tag that notes who comes up and which clicks it hears. */
function run(hold: Record<string, Promise<void>> = {}): string[] {
  const up: string[] = [];
  const registry = new TestRegistry();
  installHydration({
    root: document.body,
    document,
    registry,
    ...START_NOW,
    importDeferred: async () => ({ dom: browserDom, signal }),
    resolveChunk: (tag) => tag,
    importModule: async (tag) => {
      await hold[tag];
      if (tag === 'signup') {
        return {
          default: () => ({
            h: () => {
              up.push('signup');
            },
          }),
        };
      }
      registry.define(
        tag,
        class extends HTMLElement {
          h(): void {
            up.push(tag);
            this.shadowRoot!.addEventListener('click', () => up.push(`${tag} clicked`));
          }
        },
      );
      return undefined;
    },
  });
  return up;
}

const page = (payload: PagePayload): void => {
  publish(payload);
  app = document.createElement('div');
  document.body.append(app);
};

/** A form of the page, that notes how many times it is really sent, and by what. */
function formOf(html = '<button type="submit">Send</button>') {
  const form = document.createElement('form');
  form.innerHTML = html;
  app.append(form);
  const heard: string[] = [];
  form.addEventListener('submit', () => heard.push('submit'));
  const send = (): Event => {
    const event = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(event);
    return event;
  };
  form.requestSubmit = () => {
    send();
  };
  return { form, heard, send };
}

beforeEach(() => {
  publish();
});

describe('on load', () => {
  it('a control stays as the server painted it', async () => {
    page({ controls: ['x-field'], state: [[0, 0], []] });
    host('x-field', 0, app).id = 'alone';
    app.append(document.createElement('label'));
    const up = run();
    await settle();
    expect(up).toEqual([]);
  });

  it.each([
    ['a label of the page', (el: Element) => {
      el.id = 'phone';
      const label = document.createElement('label');
      label.htmlFor = 'phone';
      app.append(label);
    }],
    ['a label around it', (el: Element) => {
      const label = document.createElement('label');
      app.append(label);
      label.append(el);
    }],
    ['a name of its own', (el: Element) => el.setAttribute('aria-label', 'Phone')],
    ['a description', (el: Element) => el.setAttribute('aria-describedby', 'why')],
    ['a fieldset', (el: Element) => {
      const set = document.createElement('fieldset');
      app.append(set);
      set.append(el);
    }],
    ['a checkbox neither on nor off', (el: Element) => {
      const box = document.createElement('input');
      box.setAttribute('data-indeterminate', '');
      el.shadowRoot!.append(box);
    }],
  ])('one with %s comes up: that does not reach the field until it is', async (_name, tell) => {
    page({ controls: ['x-field'], state: [[0, 0], []] });
    tell(host('x-field', 0, app));
    const up = run();
    await settle();
    expect(up).toEqual(['x-field']);
  });
});

describe('a gesture on a control', () => {
  it('raises first who gives it its control, and is heard once', async () => {
    page({ controls: ['x-field'], tree: { 'x-owner': ['x-field'] }, state: [[0, 0, 0], []] });
    const owner = host('x-owner', 0, app);
    const field = host('x-field', 1, owner.shadowRoot!);
    const up = run();
    field.shadowRoot!.append(document.createElement('b'));
    field.shadowRoot!.firstElementChild!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));
    await settle();
    expect(up).toEqual(['x-field', 'x-owner', 'x-field clicked', 'x-owner clicked']);
  });
});

describe('what comes up on load, pressed while it is on its way', () => {
  const press = (el: Element): boolean =>
    el.shadowRoot!.appendChild(document.createElement('b')).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));

  it('hears every press once it is up, in their order, and once each', async () => {
    let arrive!: () => void;
    page({ controls: ['x-field'], tree: { 'x-owner': ['x-field'] }, state: [[0, 0, 0], []] });
    const owner = host('x-owner', 0, app);
    const field = host('x-field', 1, owner.shadowRoot!);
    field.setAttribute('aria-label', 'All the days');
    const up = run({ 'x-owner': new Promise((resolve) => (arrive = resolve)) });
    await settle();
    // The field is up, and who has to hear it is not.
    expect(up).toEqual(['x-field']);
    press(field);
    press(field);
    await settle();
    expect(up).toEqual(['x-field']);
    arrive();
    await settle();
    expect(up).toEqual(['x-field', 'x-owner', 'x-field clicked', 'x-owner clicked', 'x-field clicked', 'x-owner clicked']);
    press(field);
    expect(up.slice(6)).toEqual(['x-field clicked', 'x-owner clicked']);
  });
});

describe('a form that is sent', () => {
  it('waits for its controls, and the page hears it once', async () => {
    page({ controls: ['x-field'], state: [[0, 0, 0, 0], []] });
    const { form, heard, send } = formOf();
    form.addEventListener('fud:send', () => heard.push('fud:send'));
    host('x-field', 0, form);
    host('x-other', 1, form);
    const up = run();
    await settle();
    expect(send().defaultPrevented).toBe(true);
    expect(heard).toEqual([]);
    await settle();
    expect(up).toEqual(['x-field']);
    // Its fields are told first: there is no press for them to hear.
    expect(heard).toEqual(['fud:send', 'submit']);
    // Up already: it goes through untouched.
    expect(send().defaultPrevented).toBe(false);
  });

  it('counts the control that names it from somewhere else, and none of another form', async () => {
    page({ controls: ['x-field', 'x-far', 'x-lost'], state: [[0, 0, 0, 0], []] });
    const { form, send } = formOf();
    form.id = 'share';
    host('x-far', 0, app).setAttribute('form', 'share');
    host('x-lost', 1, app).setAttribute('form', 'other');
    const up = run();
    await settle();
    send();
    await settle();
    expect(up).toEqual(['x-far']);
  });

  it('brings up the route that binds it', async () => {
    page({ controls: ['signup'], route: 'signup', bodyId: 0, state: [[0, 0], []] });
    const { heard, send } = formOf();
    const up = run();
    await settle();
    expect(up).toEqual([]);
    send();
    await settle();
    expect(up).toEqual(['signup']);
    expect(heard).toEqual(['submit']);
  });

  it('waits for a control that somebody has touched and is still on its way', async () => {
    let arrive!: () => void;
    page({ controls: ['x-field'], state: [[0, 0], []] });
    const { form, heard, send } = formOf();
    const field = host('x-field', 0, form);
    const up = run({ 'x-field': new Promise((resolve) => (arrive = resolve)) });
    await settle();
    field.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));
    expect(send().defaultPrevented).toBe(true);
    await settle();
    expect(heard).toEqual([]);
    arrive();
    await settle();
    expect(up[0]).toBe('x-field');
    expect(heard).toEqual(['submit']);
  });

  it('with an Enter, comes up with the button that sends it', async () => {
    page({ controls: ['x-send'], state: [[0, 0], []] });
    const { form } = formOf('<input name="a"><input name="b">');
    host('x-send', 0, form);
    let pressed = 0;
    const up = run();
    await settle();
    form.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true }));
    const button = document.createElement('button');
    button.type = 'submit';
    button.addEventListener('click', (event) => {
      event.preventDefault();
      pressed += 1;
    });
    form.append(button);
    await settle();
    expect(up).toEqual(['x-send']);
    expect(pressed).toBe(1);
  });
});
