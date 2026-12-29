/**
 * What is wrong with a field that has no control, and who says it: the PAGE — what its server
 * answered — or the browser. One at a time, and in one place.
 *
 * What the page says is there until the user edits the field: what was wrong is no longer there, and
 * nobody has looked at what is there now. Its text is the view's, and the view goes on writing it. So
 * its nodes are taken out and kept, and put back when there is something to say again.
 *
 * `place` is where the page writes it, and `message` where the browser's words go. They are the same
 * element, `<p error=@ctrl>@error</p>`, or two.
 */

export interface PageError {
  /** The user has edited the field: what the page said is not said any more. */
  answer(field: Element): void;
  /** The view may have written another one: if it has, it is said. */
  look(field: Element): void;
  /** The form has been sent: what the page says of it counts again. */
  sent(field: Element): void;
  /**
   * Says what the browser finds wrong, and marks the field. With nothing said and nothing to say it
   * touches nothing: the page may have marked the field for reasons of its own.
   */
  tell(field: Element, text: string): void;
  /** Whether the browser's words are there. */
  readonly telling: boolean;
}

export function pageError(place: Element | null, message: Element | null): PageError {
  /** The nodes of the view, while they are out of their place; `null` while they are in it. */
  let out: readonly ChildNode[] | null = null;
  // Read when it is asked, and not kept: the view may still be putting its text there.
  const textOf = (): string => (out ?? [...(place?.childNodes ?? [])]).map((node) => node.textContent).join('');
  /** What the page said last, and whether the user has answered it. */
  let seen = textOf();
  let answered = false;
  let told = '';

  const mark = (field: Element, wrong: boolean): void => {
    if (wrong) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
  };
  const takeOut = (): void => {
    out ??= [...place!.childNodes];
    place!.replaceChildren();
  };
  /** The page's own words, where they go. */
  const show = (field: Element): void => {
    answered = false;
    if (place === message) told = '';
    if (out !== null) place!.replaceChildren(...out);
    out = null;
    if (seen !== '') mark(field, true);
  };

  return {
    answer(field) {
      seen = textOf();
      if (answered || seen === '') return;
      answered = true;
      takeOut();
      mark(field, false);
    },
    look(field) {
      const before = seen;
      seen = textOf();
      // With something new to say it takes the place of whatever was there.
      if (seen !== before && (answered || seen !== '')) show(field);
    },
    sent(field) {
      if (answered) show(field);
    },
    tell(field, text) {
      if (message === null || text === told) return;
      told = text;
      if (place === message) takeOut();
      message.textContent = text;
      if (place === message && text === '' && !answered) show(field);
      mark(field, text !== '');
    },
    get telling() {
      return told !== '';
    },
  };
}
