/**
 * `FudicFieldElement` — a control-component whose control is OPTIONAL. With one it is a
 * `FudicControlElement` and nothing else; without it, it is to any `<form>` the native field it
 * holds. The emit extends this one when the component declares its `ctrl` as optional, so a page
 * whose components always take a control does not download it.
 */

import { effect, type Cleanup } from '@fudic/core';
import { counter } from './count.js';
import { FudicControlElement } from './element.js';
import { mixed } from './mixed.js';
import type { FieldTarget } from './field.js';
import {
  followField,
  lookForWrong,
  noteSent,
  report,
  resetField,
} from './native-field.js';
import { shower, type Shower } from './shown.js';
import { pageError, type PageError } from './page-error.js';

export abstract class FudicFieldElement extends FudicControlElement {
  /** The id of the element with the `error=` of its field, copied by the emit; `null` without one. */
  static readonly messageTarget: string | null = null;

  /** Where its author writes the error of the field, or `null`. */
  #message(): HTMLElement | null {
    const id = (this.constructor as typeof FudicFieldElement).messageTarget;
    return id === null ? null : this.shadowRoot!.getElementById(id);
  }

  #said: PageError | null = null;

  /** What the page says is wrong with it, inside the element with its `error=`. */
  get #page(): PageError {
    return (this.#said ??= pageError(this.#message()));
  }

  #count: ((length: number) => void) | null = null;
  #show: Shower | null = null;
  #counting: Cleanup | null = null;
  #mixed: (() => void) | null = null;

  override h(props: readonly unknown[]): void {
    super.h(props);
    this.#follow();
  }

  override c(props: readonly unknown[]): void {
    super.c(props);
    this.#follow();
  }

  override u(props: readonly unknown[]): void {
    super.u(props);
    this.#follow();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (!(#count in this)) return;
    // Moved in the page, it leaves and comes back.
    if (this.#count !== null || this.#show !== null) this.#follow();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (!(#count in this)) return;
    this.#counting?.();
    this.#counting = null;
  }

  /**
   * What its author asks for with a mark: a checkbox neither on nor off, and what is written, counted
   * from the control or from the field.
   */
  #follow(): void {
    this.#count ??= counter(this.shadowRoot!);
    const count = this.#count;
    this.#show ??= shower(this.shadowRoot!);
    const show = this.#show;
    const field = this.field();
    if (field?.type === 'checkbox' && field === this.target()) (this.#mixed ??= mixed(field))();
    if ((count === null && show === null) || field === null) return;
    const target = this.target()!;
    const { control } = this;
    const tell = (): void => {
      const value = control === null ? undefined : control();
      const text = control === null ? this.value : String(value ?? '');
      show?.(target, text, value);
      const { length } = text;
      // A date that is half written has no value, and it is not empty.
      count?.(length === 0 && field.validity.badInput ? 1 : length);
    };
    if (control === null) tell();
    if (control === null && this.#counting !== null) return;
    this.#counting?.();
    const off = control === null ? null : effect(tell);
    const heard = ['input', 'focusout'];
    for (const type of heard) target.addEventListener(type, tell);
    this.#counting = () => {
      off?.();
      for (const type of heard) target.removeEventListener(type, tell);
    };
  }

  protected override retaken(): void {
    this.#counting?.();
    this.#counting = null;
    this.#count = null;
    this.#show = null;
    this.#mixed = null;
    this.#said = null;
    this.#follow();
  }

  /** The form it belongs to, as a native field says it. */
  get form(): HTMLFormElement | null {
    return this.internals.form;
  }

  #form: HTMLFormElement | null = null;

  readonly #sent = (): void => {
    const field = this.target();
    if (field === null || this.control !== null) return;
    this.#page.sent(field);
    noteSent(this.#form!);
  };

  /** The browser calls it when the element gets a form, changes it or loses it. */
  formAssociatedCallback(form: HTMLFormElement | null): void {
    this.#form?.removeEventListener('submit', this.#sent);
    this.#form = form;
    form?.addEventListener('submit', this.#sent);
  }

  protected override followField(target: FieldTarget): Cleanup {
    return followField(this, this.internals, target, this.#message(), this.#page);
  }

  protected override moved(): void {
    const field = this.target();
    if (field === null) return;
    report(this, this.internals, field, this.#message());
    // With a control it is its form that says it.
    if (this.control === null) this.#page.look(field);
    if (field.disabled) this.#page.tell(field, '');
    lookForWrong();
  }

  /** The browser calls it when its `<form>` is reset. With a control, the form puts it back. */
  formResetCallback(): void {
    const field = this.target();
    if (field === null || this.control !== null) return;
    resetField(field);
    this.#count?.(this.value.length);
    this.#show?.(field, this.value);
    report(this, this.internals, field, this.#message());
    this.#page.answer(field);
    this.#page.tell(field, '');
  }
}
