/**
 * An Enter pressed in a field before the button that sends its form exists.
 *
 * A component can only give a form its submit button once its code runs. Until then the browser
 * finds none: with several text fields it does nothing with the Enter, and nobody would repeat it.
 * So the Enter waits for what its form still needs, and presses the button that came with it.
 *
 * A form with one text field, or with a button already, is sent by the browser itself: it is left
 * alone, or it would be sent twice.
 */

/** The input types whose number decides whether the browser sends a form that has no button. */
const TEXT_LIKE = /^(text|search|tel|url|email|password|date|month|week|time|datetime-local|number)$/u;

const fieldsOf = (form: HTMLFormElement): readonly HTMLInputElement[] =>
  [...form.elements] as unknown as readonly HTMLInputElement[];

/** `form.elements` leaves the image buttons out, and they send a form too. */
const buttonOf = (form: HTMLFormElement): HTMLElement | null =>
  fieldsOf(form).find((el) => el.type === 'submit') ?? form.querySelector<HTMLElement>('input[type=image]');

/** `ready` brings up what a form still needs, or answers `null` when it needs nothing. */
export function createEnter(ready: (form: HTMLFormElement) => Promise<void> | null): (event: Event) => void {
  /** The last Enter of each form that waits: pressed three times, the form is sent once. */
  const waiting = new Map<HTMLFormElement, Event>();

  return (event) => {
    const { key, isComposing } = event as KeyboardEvent;
    if (event.type !== 'keydown' || key !== 'Enter' || isComposing) return;
    const field = event.composedPath()[0] as HTMLInputElement;
    const { form } = field;
    if (field.localName !== 'input' || form === null || buttonOf(form) !== null) return;
    if (fieldsOf(form).filter((el) => TEXT_LIKE.test(el.type)).length < 2) return;
    const pending = ready(form);
    if (pending === null) return;
    const first = !waiting.has(form);
    waiting.set(form, event);
    if (!first) return;
    void pending.then(() => {
      const last = waiting.get(form)!;
      waiting.delete(form);
      // Whoever cancelled the Enter used it for something else, as with any other form.
      if (!last.defaultPrevented) buttonOf(form)?.click();
    });
  };
}
