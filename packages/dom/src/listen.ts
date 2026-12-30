/**
 * The one listener of the gestures of a page that hydrates.
 *
 * It is written in the `<head>`, so it is there before the user can touch anything, and it never
 * leaves: the runtime does not listen again, it asks this one for the gestures (`fud:listen`). Until
 * then they wait here, in order. A page with nothing to hydrate has neither of the two.
 *
 * The page carries it inside, uncached, so it only listens, keeps and cancels. How a gesture is
 * repeated is the runtime's (`@fudic/core`, `replay.ts`).
 *
 * `listener.ts` is this same function minified: `node scripts/minify-listener.mjs` writes it.
 */

/**
 * Who gets the gestures from then on. `ours`: it landed on a component, or it is waited for anyway.
 * It answers whether it keeps this one for later, as this listener did until then.
 */
export type TakeGesture = (event: Event, target: EventTarget, ours: boolean) => boolean;

export function listen(root: EventTarget): void {
  const HOST = '[data-fud-id]';
  const waiting: [event: Event, target: EventTarget][] = [];
  let take: TakeGesture | undefined;

  const has = (node: EventTarget, selector: string): boolean => (node as Partial<Element>).matches?.(selector) === true;
  /** What the browser does by itself, with no script: a link, and the button that sends a form. */
  const native = (node: EventTarget): boolean =>
    has(node, 'a[href],area[href]') || (has(node, '[type=image],[type=submit],button:not([type])') && (node as HTMLButtonElement).form !== null);

  /**
   * A `change` does not leave the component of its field, and an `input` always comes before it: behind
   * one that is kept, it is kept too. Once the runtime is up nothing is, and nothing is added.
   */
  const expectChange = (type: string, target: EventTarget): void => {
    if (type === 'input') target.addEventListener('change', on, { capture: true, once: true });
  };

  const on = (event: Event): void => {
    const { type } = event;
    const path = event.composedPath();
    const target = path[0]!;
    const sent = type === 'submit';
    const ours =
      type === 'change' ||
      // An Enter counts anywhere: the button that sends its form may still be on its way.
      (event as KeyboardEvent).key === 'Enter' ||
      // A form sent with a component that is not up would go without what is written in it.
      (sent
        ? (target as Element).querySelector(HOST) !== null || document.querySelector(`${HOST}[form]`) !== null
        : path.some((node) => has(node, HOST)));
    if (take !== undefined) {
      if (take(event, target, ours)) expectChange(type, target);
      return;
    }
    const pressed = /click|menu/u.test(type);
    if (!ours || (pressed && path.some(native))) return;
    // Repeated, a click would tick a box twice. On a field that is written, or that opens something
    // only for the user, its own effect is kept.
    if (sent || (pressed && !has(target, 'select,textarea,input:not([type=checkbox],[type=radio],[type=button],[type=reset],[type=submit],[type=image],[type=color])'))) {
      event.preventDefault();
    }
    event.stopImmediatePropagation();
    // The browser forgets it when the event is over.
    const { relatedTarget } = event as FocusEvent;
    if (relatedTarget) Object.defineProperty(event, 'relatedTarget', { value: relatedTarget });
    waiting.push([event, target]);
    expectChange(type, target);
  };

  // What is a gesture, and none that fires hundreds of times a second.
  for (const type of 'click dblclick auxclick contextmenu keydown keyup beforeinput input focusin focusout submit'.split(' ')) {
    root.addEventListener(type, on, true);
  }
  root.addEventListener(
    'fud:listen',
    (event) => {
      const taker = (event as CustomEvent<TakeGesture>).detail;
      take = taker;
      for (const [gesture, target] of waiting) taker(gesture, target, true);
    },
    { once: true },
  );
}
