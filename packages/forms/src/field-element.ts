/**
 * `FudicFieldElement` — a control-component whose control is OPTIONAL. With one it is a
 * `FudicControlElement` and nothing else; without it, it is to any `<form>` the native field it
 * holds. The emit extends this one when the component declares its `ctrl` as optional, so a page
 * whose components always take a control does not download it.
 */

import type { Cleanup } from '@fudic/core';
import { FudicControlElement } from './element.js';
import type { NativeField } from './field.js';
import {
  followField,
  lookForWrong,
  noteSent,
  report,
  resetField,
  tell,
  type Wording,
} from './native-field.js';

export abstract class FudicFieldElement extends FudicControlElement {
  /** The id of the element with the `error=` of its field, copied by the emit; `null` without one. */
  static readonly messageTarget: string | null = null;

  /** Where its author writes the error of the field, or `null`. */
  #message(): HTMLElement | null {
    const id = (this.constructor as typeof FudicFieldElement).messageTarget;
    return id === null ? null : this.shadowRoot!.getElementById(id);
  }

  #wording: Wording | null = null;

  /**
   * How the component says what is wrong with its field, in the language of the page. Without it, the
   * browser says it in its own. A control words its errors itself.
   */
  set wording(wording: Wording) {
    this.#wording = wording;
    const field = this.field();
    if (field !== null && this.control === null) report(this, this.internals, field, wording);
  }

  /** The form it belongs to, as a native field says it. */
  get form(): HTMLFormElement | null {
    return this.internals.form;
  }

  #form: HTMLFormElement | null = null;

  readonly #sent = (): void => {
    if (this.control === null) noteSent(this.#form!);
  };

  /** The browser calls it when the element gets a form, changes it or loses it. */
  formAssociatedCallback(form: HTMLFormElement | null): void {
    this.#form?.removeEventListener('submit', this.#sent);
    this.#form = form;
    form?.addEventListener('submit', this.#sent);
  }

  protected override followField(field: NativeField): Cleanup {
    return followField(this, this.internals, field, this.#message(), () => this.#wording);
  }

  protected override moved(): void {
    const field = this.field();
    if (field === null) return;
    report(this, this.internals, field, this.#wording);
    if (field.disabled) tell(field, this.#message(), '');
    lookForWrong();
  }

  /** The browser calls it when its `<form>` is reset. With a control, the form puts it back. */
  formResetCallback(): void {
    const field = this.field();
    if (field === null || this.control !== null) return;
    resetField(field);
    report(this, this.internals, field, this.#wording);
    tell(field, this.#message(), '');
  }
}
