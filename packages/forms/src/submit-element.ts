/**
 * `FudicSubmitElement` — a component that SENDS its form, as a `<button type="submit">` does. The emit
 * extends this one when its author writes `formassociated="submit"` on the root template.
 *
 * A button in a shadow root belongs to no form outside it. So the host gets a native one that nobody
 * sees, among its children, where the form does find it: the one Enter presses, and the one that a
 * press on the component presses.
 *
 * Its author writes two things on the host, and both are optional: `form`, the id of the form it sends
 * when it is not inside it, and `data-off` while it sends nothing.
 */

import { FudicControlElement } from './element.js';

export abstract class FudicSubmitElement extends FudicControlElement {
  #native: HTMLButtonElement | null = null;
  #heard = false;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#ready();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#native?.remove();
    this.#native = null;
  }

  override h(props: readonly unknown[]): void {
    super.h(props);
    this.#ready();
  }

  override c(props: readonly unknown[]): void {
    super.c(props);
    this.#ready();
  }

  override u(props: readonly unknown[]): void {
    super.u(props);
    this.#ready();
  }

  /** The native button in its place, for the form the host names now, and the presses heard. */
  #ready(): void {
    if (!this.#heard && this.shadowRoot !== null) {
      this.#heard = true;
      this.shadowRoot.addEventListener('click', () => this.#native?.click());
    }
    if (!this.isConnected) return;
    this.#native ??= this.#give();
    const form = this.getAttribute('form');
    if (form === null) this.#native.removeAttribute('form');
    else this.#native.setAttribute('form', form);
  }

  #give(): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'submit';
    button.hidden = true;
    // In no slot of the component, so it is drawn nowhere.
    button.slot = 'native';
    button.addEventListener('click', (event) => {
      // The page already heard the press on the component: it does not hear another one.
      event.stopPropagation();
      if (this.hasAttribute('data-off')) event.preventDefault();
    });
    this.append(button);
    return button;
  }
}
