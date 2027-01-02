/** An Enter pressed before the button that sends the form is there. */

import { beforeEach, describe, expect, it } from 'vitest';
import { createEnter } from '../../src/hydrate/enter.js';

let form: HTMLFormElement;
let clicks: number;
let release: () => void;
let pending: Promise<void> | null;

beforeEach(() => {
  document.body.innerHTML = '<form><input name="name"><input name="email" type="email"></form>';
  form = document.querySelector('form')!;
  clicks = 0;
  pending = new Promise((resolve) => {
    release = resolve;
  });
  const enter = createEnter(() => pending);
  form.addEventListener('keydown', enter, true);
  form.addEventListener('keyup', enter, true);
});

function press(init: KeyboardEventInit = {}, type = 'keydown', target: Element = form.elements[0]!): KeyboardEvent {
  const event = new KeyboardEvent(type, { key: 'Enter', bubbles: true, cancelable: true, composed: true, ...init });
  target.dispatchEvent(event);
  return event;
}

/** The button a component gives the form when its code runs. */
function button(): void {
  const el = document.createElement('button');
  el.type = 'submit';
  el.addEventListener('click', (event) => {
    event.preventDefault();
    clicks += 1;
  });
  form.append(el);
}

async function arrive(): Promise<void> {
  release();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('an Enter before the button', () => {
  it('waits for it and presses it', async () => {
    press();
    button();
    expect(clicks).toBe(0);
    await arrive();
    expect(clicks).toBe(1);
  });

  it('pressed three times, the form is sent once', async () => {
    press();
    press();
    press();
    button();
    await arrive();
    expect(clicks).toBe(1);
  });

  it('does nothing when no button came', async () => {
    press();
    await arrive();
    expect(clicks).toBe(0);
  });

  it('does nothing when the page used the Enter for something else', async () => {
    form.addEventListener('keydown', (event) => event.preventDefault());
    press();
    button();
    await arrive();
    expect(clicks).toBe(0);
  });
});

describe('what the browser answers by itself is left alone', () => {
  it('a form with one text field', async () => {
    form.innerHTML = '<input name="name"><input type="checkbox">';
    press();
    button();
    await arrive();
    expect(clicks).toBe(0);
  });

  it('a form that had its button', async () => {
    button();
    press();
    await arrive();
    expect(clicks).toBe(0);
  });

  it('a form with an image button', async () => {
    form.insertAdjacentHTML('beforeend', '<input type="image" alt="Go">');
    press();
    button();
    await arrive();
    expect(clicks).toBe(0);
  });

  it('nothing is coming up', async () => {
    pending = null;
    press();
    button();
    await arrive();
    expect(clicks).toBe(0);
  });
});

describe('what is not an Enter that sends', () => {
  it.each([
    ['another key', { key: 'a' }, 'keydown'],
    ['its release', {}, 'keyup'],
    ['one that accepts what is being composed', { isComposing: true }, 'keydown'],
  ])('%s', async (_, init, type) => {
    press(init, type);
    button();
    await arrive();
    expect(clicks).toBe(0);
  });

  it('a new line in a textarea', async () => {
    form.insertAdjacentHTML('beforeend', '<textarea></textarea>');
    press({}, 'keydown', form.querySelector('textarea')!);
    button();
    await arrive();
    expect(clicks).toBe(0);
  });

  it('a field outside a form', async () => {
    const enter = createEnter(() => pending);
    const alone = document.createElement('input');
    document.body.append(alone);
    alone.addEventListener('keydown', enter);
    press({}, 'keydown', alone);
    button();
    await arrive();
    expect(clicks).toBe(0);
  });
});
