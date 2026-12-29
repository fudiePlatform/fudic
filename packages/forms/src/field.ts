/** The native field inside a control-component: which one it is, and the Enter it cannot answer. */

/** The native elements that hold a value. */
export type NativeField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function isNativeField(el: Element | null): el is NativeField {
  return el !== null && /^(input|select|textarea)$/u.test(el.localName);
}

/**
 * An Enter in a field sends its form: the browser does it for a field of the form, and one in a
 * shadow root has none. As it does, it presses the first button that sends the form, and with no
 * button it sends a form of one field.
 *
 * In a task of its own, because the page may cancel the key further up, after this has heard it, and
 * a microtask runs before the page does.
 */
export function sendOnEnter(internals: ElementInternals, field: NativeField): void {
  if (field.localName !== 'input') return;
  field.addEventListener('keydown', (event) => {
    const { key, isComposing } = event as KeyboardEvent;
    if (key !== 'Enter' || isComposing) return;
    setTimeout(() => {
      const { form } = internals;
      if (event.defaultPrevented || form === null) return;
      const elements = [...form.elements] as HTMLElement[];
      const button =
        elements.find((el) => (el as HTMLButtonElement).type === 'submit') ??
        form.querySelector<HTMLElement>('input[type=image]');
      if (button !== null) button.click();
      else if (elements.filter((el) => /^input$|-/u.test(el.localName)).length === 1) form.requestSubmit();
    });
  });
}
