/**
 * Step 6 of path 2: re-emitting the gesture that had nobody to handle it (SDD-17 §4.5).
 *
 * The event is rebuilt with its ORIGINAL constructor — `new e.constructor(type, …)` — with
 * `Event` as the fallback, and dispatched on `composedPath()[0]`: in the capture phase
 * `e.target` is retargeted to the host, while the real target lives inside the shadow.
 *
 * **The replay re-enters the capturer, and that is deliberate.** It is `composed` like the
 * original and the capturer sits on the document, so it comes straight back — harmless,
 * because the instance is already in `hydrated` and falls into path 1, where the runtime
 * withdraws. The closure is that state check, not switching `composed` off.
 *
 * **What the handler reads travels with it.** A `keydown` replayed without its `key`, or an
 * `input` without its `inputType`, reaches a handler that cannot tell what happened. So the
 * init is copied from the original, field by field, for every field the family of events the
 * capturer listens to carries — and only those the original actually has, because an init
 * member a constructor does not know is ignored, while one the event lacks would be invented.
 */

/** The constructor side of any event: `Event` and every subclass take `(type, init)`. */
type EventCtor = new (type: string, init: EventInit) => Event;

/**
 * The init members worth copying: the `UIEvent`, `MouseEvent`, `PointerEvent`,
 * `KeyboardEvent`, `InputEvent` and `FocusEvent` dictionaries, which are the families of the
 * captured types. Read-only state the constructor recomputes (`target`, `timeStamp`,
 * `isTrusted`) is deliberately absent.
 */
const INIT_KEYS: readonly string[] = [
  // UIEvent
  'view',
  'detail',
  // modifiers, shared by mouse and keyboard
  'ctrlKey',
  'shiftKey',
  'altKey',
  'metaKey',
  // MouseEvent
  'screenX',
  'screenY',
  'clientX',
  'clientY',
  'movementX',
  'movementY',
  'button',
  'buttons',
  // MouseEvent, FocusEvent
  'relatedTarget',
  // PointerEvent
  'pointerId',
  'pointerType',
  'isPrimary',
  'width',
  'height',
  'pressure',
  // KeyboardEvent
  'key',
  'code',
  'location',
  'repeat',
  'isComposing',
  'charCode',
  'keyCode',
  // InputEvent
  'data',
  'inputType',
  'dataTransfer',
];

/** The original's init, read NOW: after an `await` some of it is no longer there. */
function initOf(event: Event): EventInit {
  const source = event as unknown as Record<string, unknown>;
  const init: Record<string, unknown> = {
    bubbles: true,
    cancelable: true,
    composed: event.composed,
  };
  for (const key of INIT_KEYS) {
    if (key in event) init[key] = source[key];
  }
  return init as EventInit;
}

/**
 * Whether `target` is a file input: its click and its Enter open the file dialog, which the
 * browser shows only for a gesture of the user (SDD-81). The capturer does not cancel one, and
 * its click is replayed as a plain `Event`, which a listener hears and which opens nothing: a
 * replayed `MouseEvent` would be a second dialog.
 */
export function opensPicker(target: EventTarget): boolean {
  const el = target as Partial<HTMLInputElement>;
  return el.localName === 'input' && el.type === 'file';
}

/** Input types whose default action is NOT typing: cancelling them loses no character. */
const NON_TEXT_INPUTS = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'image',
  'file',
  'color',
  'range',
  'hidden',
]);

/**
 * Whether the gesture's target is somewhere the user WRITES.
 *
 * There the default action is the point: a `keydown` cancelled on a text field is a character
 * that never appears, and a synthetic event does not type it back. Duck-typed, like the rest
 * of this runtime, because what matters is what the node offers and not its class.
 */
function isEditable(target: EventTarget): boolean {
  const el = target as Partial<HTMLInputElement>;
  if (el.isContentEditable === true) return true;
  if (el.localName === 'textarea' || el.localName === 'select') return true;
  // An `<input>` always answers `type` — `text` when nobody wrote one.
  return el.localName === 'input' && !NON_TEXT_INPUTS.has((target as HTMLInputElement).type);
}

/**
 * Whether the browser answers this key in a way no replay can repeat: Tab moves the focus, Enter
 * and Space press a button, the arrows move a slider or a radio. A synthetic key does none of it,
 * so cancelled it would be lost. The click that comes out of a press is a gesture too, and that
 * one is held and repeated.
 */
function answeredByBrowser(event: Event, target: EventTarget): boolean {
  const { key } = event as Partial<KeyboardEvent>;
  // The keys and the elements they press, as one word: `Enter button`. On an `<input>`, any key.
  return key !== undefined && /^Tab |^(Enter| ) (button|a|summary)$| input$/u.test(`${key} ${(target as Element).localName}`);
}

/**
 * Cancel a gesture the handler is not there to see, keeping what the user typed — and the file
 * dialog a click on a file input opens: the browser shows it only for the user's own click, so a
 * cancelled one would leave the user with no dialog, and the choice arrives later as a `change`.
 */
export function withhold(event: Event, target: EventTarget): void {
  if (!isEditable(target) && !opensPicker(target) && !answeredByBrowser(event, target)) event.preventDefault();
  event.stopImmediatePropagation();
}

/**
 * Snapshot the gesture NOW and hand back the one function that repeats it.
 *
 * Snapshotting is not an optimization: by the time the replay runs, several `await`s have
 * passed and the event is no longer being dispatched, so `composedPath()` is empty and
 * `target` has been retargeted back. What the replay needs has to be read synchronously,
 * inside the capture listener.
 *
 * It answers whether nobody cancelled the repeated gesture, as `dispatchEvent` does.
 */
export function replayer(event: Event, target: EventTarget): () => boolean {
  const type = event.type;
  const init = initOf(event);
  const Ctor = type === 'click' && opensPicker(target) ? Event : (event.constructor as EventCtor);
  return () => {
    let replay: Event;
    try {
      replay = new Ctor(type, init);
    } catch {
      // A constructor that refuses `(type, init)` — a legacy interface, an event created by
      // `document.createEvent`. The gesture is worth more than its exact class.
      replay = new Event(type, init);
    }
    return type === 'click' ? press(target, replay) : target.dispatchEvent(replay);
  };
}

/**
 * A repeated click on the text of a `<label>` presses its field, as the user's did. Firefox takes it for
 * a selection of text and presses nothing: it remembers where the button went down, from the click that
 * was held, and a click made by code is not there. So when it has not reached the field, the field is
 * pressed. What is pressed inside the label by itself, as a link, is not the label's.
 */
function press(target: EventTarget, click: Event): boolean {
  const label = (target as Partial<Element>).closest?.('a,button,input,select,textarea,label') as Partial<HTMLLabelElement> | null | undefined;
  const field = label?.localName === 'label' ? label.control : undefined;
  let reached = false;
  const heard = (): void => {
    reached = true;
  };
  field?.addEventListener('click', heard, true);
  const allowed = target.dispatchEvent(click);
  field?.removeEventListener('click', heard, true);
  if (allowed && !reached) field?.click();
  return allowed;
}
