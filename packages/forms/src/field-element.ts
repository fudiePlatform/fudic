/**
 * `FudicFieldElement` — a control-component whose control is OPTIONAL. With one it is a
 * `FudicControlElement` and nothing else; without it, it is to any `<form>` the native field it
 * holds. The emit extends this one when the component declares its `ctrl` as optional, so a page
 * whose components always take a control does not download it.
 */

import type { Cleanup } from '@fudic/core';
import { FudicControlElement } from './element.js';
import type { NativeField } from './field.js';
import { followField, keepingEdits, paintedIn, report, resetField, tell } from './native-field.js';

export abstract class FudicFieldElement extends FudicControlElement {
  /** The id of the element with the `error=` of its field, copied by the emit; `null` without one. */
  static readonly messageTarget: string | null = null;

  /** Where its author writes the error of the field, or `null`. */
  #message(): HTMLElement | null {
    const id = (this.constructor as typeof FudicFieldElement).messageTarget;
    return id === null ? null : this.shadowRoot!.getElementById(id);
  }

  protected override followField(field: NativeField): Cleanup {
    return followField(this, this.internals, field, this.#message());
  }

  /** What the view wrote last in the field. Before its first update, what the server painted. */
  #painted: string | boolean | null = null;

  protected override repaint(update: () => void): void {
    const field = this.field();
    if (field === null) update();
    else this.#painted = keepingEdits(field, this.#painted ?? paintedIn(field), update);
  }

  protected override moved(): void {
    const field = this.field();
    if (field === null) return;
    report(this, this.internals, field);
    if (field.disabled) tell(field, this.#message(), '');
  }

  /** The browser calls it when its `<form>` is reset. With a control, the form puts it back. */
  formResetCallback(): void {
    const field = this.field();
    if (field === null || this.control !== null) return;
    resetField(field);
    report(this, this.internals, field);
    tell(field, this.#message(), '');
  }
}
