/**
 * `bindForm` — the `<form>` itself: STATE, never action (SDD-34 §4.4).
 *
 * It sends only when it is told where: `form:=@save` hands it the server function (SDD-56
 * §4.7), and then a valid submit calls it instead of navigating. Without it, who submits the
 * data and where is the author's (`@submit`, decision 96) or the native `<form>`'s. What this
 * binds besides is the three things that are about the FORM and not about any one field:
 * making the hidden errors visible, moving the focus to the first that failed, and announcing
 * the summary.
 *
 * **Why the focus moves.** `aria-describedby` does not cross a shadow boundary, so a summary
 * living in the form's tree cannot describe a field living inside a control-component's. The
 * portable answer is to put the caret on the failing field: focus is announced wherever it
 * lands, with no IDREF involved. A summary with `fields` is the other answer (BUG-42 §4.7): the
 * focus goes to it, and each of its entries links to its field.
 */

import { loading, settled } from '../contract/registry.js';
import { internalsOf } from '../internals.js';
import { SERVER_RULE } from '../messages.js';
import type { AnyForm, AnyNode, ErrorMap, Errors, Progress } from '../types.js';
import { bindSummary } from './summary.js';
import type { Cleanup } from './types.js';
import { onSelf, repaint, undo } from './wiring.js';

/**
 * The first failing field of the form, in tree order — the order `elements` lists them in.
 *
 * Two marks, because a field can live in two trees. A field in the form's own tree carries the
 * `aria-invalid` its error effect wrote. A control-component's `<input>` lives in ITS shadow root,
 * where nothing from here reaches — but its host is a listed element of this form, its
 * `validity` is the one `setValidity` keeps, and focusing the host lands in the `<input>` through
 * `delegatesFocus`. A fieldset is never invalid by its own `validity`: it is barred from
 * constraint validation, whatever it contains. A listed element with no `validity` at all — a
 * form-associated element that does not expose it — is not one this can judge.
 */
function firstInvalid(el: HTMLFormElement): HTMLElement | undefined {
  return [...el.elements].find(
    (field) =>
      field.getAttribute('aria-invalid') === 'true' ||
      (field as { readonly validity?: ValidityState }).validity?.valid === false,
  ) as HTMLElement | undefined;
}

/**
 * A refusal of the server, recognised by its shape: `@fudic/http`'s `HttpError` is a class of a
 * package this one does not depend on, and the form only needs what it carries.
 */
interface Refusal {
  readonly status: number;
  /** A 422's errors by path; absent on any other status. */
  readonly errors?: ErrorMap | null;
  readonly summary?: Errors | null;
  /** The problem (RFC 9457) it came with: `{ status, title, detail? }`. */
  readonly problem?: { readonly status: number; readonly title: string; readonly detail?: string };
}

/** What the send of `form:=` is given besides the form: the options of a function's call. */
interface SendOptions {
  readonly onProgress: (p: Progress | null) => void;
  /** Aborted by `$cancel()`, or by the next send. */
  readonly signal: AbortSignal;
}

/**
 * The send of `form:=`: a server function of `@fudic/http`. `unhandled` is where an error goes
 * that no `fudic:error` handler took — the error page.
 */
interface Send {
  (form: AnyForm, options: SendOptions): Promise<unknown>;
  readonly unhandled?: (error: unknown) => unknown;
}

/** A cancelled call is not a failure: nobody hears about it, as with `error-pages`. */
const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';

/**
 * What `fudic:error` carries: always an `Error`, so the type the view is given does not lie. A
 * client step may reject with anything; what is not an `Error` travels as its `cause`.
 */
function asError(error: unknown): Error {
  return error instanceof Error
    ? error
    : new Error('fudic:error: the call was rejected with a non-Error value', { cause: error });
}

function statusOf(error: unknown): number | undefined {
  const status = (error as { readonly status?: unknown } | null | undefined)?.status;
  return typeof status === 'number' ? status : undefined;
}

/**
 * Paint a refusal the form keeps: a 422's errors where they belong, or — a 409, a 400 with
 * nothing per field — the server's sentence as the form's own error, under `SERVER_RULE`.
 */
function keep(form: AnyForm, refusal: Refusal): void {
  const errors = refusal.errors ?? null;
  const summary = refusal.summary ?? null;
  // What the server said itself, per field or about the whole form: painted as it said it.
  if (errors !== null || summary !== null) {
    form.$setErrors(errors ?? {}, summary);
    return;
  }
  const problem = refusal.problem ?? { status: refusal.status, title: String(refusal.status) };
  form.$setErrors({}, { [SERVER_RULE]: problem });
}

/**
 * `summary` is the element the author marked with `summary="@form"`, or `null`. `links` is the
 * map path → id the emit writes for a summary with `fields`, and `null` without it (BUG-42 §4.7).
 * `fields` is the map path → id of every field of the form that has one: what `$issues()` links
 * to, so a summary the author paints himself — a component, a snippet — can point at its field.
 */
export function bindForm(
  el: HTMLFormElement,
  form: AnyForm,
  summary: HTMLElement | null,
  links: Readonly<Record<string, string>> | null = null,
  send?: Send,
  fields: Readonly<Record<string, string>> | null = null,
): Cleanup {
  if (fields !== null) internalsOf(form as unknown as AnyNode).linkFields?.(fields);
  // Make the errors visible and move the focus: to the summary that lists the fields, if there
  // is one (BUG-42 §4.7), or to the first field that failed.
  const stop = (): void => {
    // Cascade first: errors are hidden until a control is touched (§4.2), so without this
    // the user would be stopped by errors they cannot see.
    form.$touch();
    if (summary !== null && links !== null) summary.focus();
    else firstInvalid(el)?.focus();
  };
  const offs: Cleanup[] = [
    // `onSelf` and not `on`: the form's `submit` is the one subscription in this package that
    // delegation cannot pay for. There is one form per root, so the root would hold the same
    // single listener it holds now — and an author's `@submit` that calls `stopPropagation()`
    // would stop the event before the root ever saw it, which is this validation, gone quietly.
    onSelf(el, 'submit', (event) => {
      // **Not before the rules are in** (BUG-62). The browser root registers their
      // implementations with dynamic imports, and a submit that lands first would decide on
      // rules that have not answered: an empty form would go through. This one is stopped before
      // anybody else hears it — the author's `@submit` included — and made again once they are.
      if (loading()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        void settled().then(() => el.requestSubmit());
        return;
      }
      // **Validate first, then decide on what is known NOW** (BUG-41 §4.2). `$validate`
      // publishes every rule that answers synchronously before it returns, so a `required` on
      // an empty field stops the very first submit, and an error the user has since corrected
      // is gone before the decision reads it. Only an asynchronous rule answers too late to
      // count; its verdict lands on record for the next submit, and it cannot un-send this one.
      //
      // That is not a resignation. The one who decides is the server — that is what the
      // server validators and the 422 are for (§4.7, SDD-33 §4.6). The client check is a
      // courtesy, and a courtesy that blocks the form while it thinks is worse than none.
      // Every attempt counts: it is what lets a summary with `fields` list the errors of the
      // fields — a summary sums up a submit, it does not chase the user field by field.
      internalsOf(form as unknown as AnyNode).markSubmitted();
      void form.$validate();
      const valid = form.$errors() === null && form.$summary() === null;
      if (valid && send === undefined) return;
      event.preventDefault();
      if (!valid) {
        stop();
        return;
      }
      // `form:=@save` (SDD-56 §4.7): a valid form is SENT, never navigated with. A status the
      // form keeps (`catches`: 400, 409 and 422 unless it says otherwise) goes into it like a
      // client error; anything else is announced on the `<form>`, where the view listens with
      // `@fudic:result` / `@fudic:error`.
      // Its bytes feed `$progress()` while it is in flight (SDD-81 §3.6): the call says `null` once
      // it moves no more, whatever it came to.
      const internals = internalsOf(form as unknown as AnyNode);
      const at = internals.epoch();
      void send!(form, { onProgress: (p) => internals.progress!(p), signal: internals.send!() }).then(
        (value) => {
          // Before the page hears it: a `$reset` in its handler empties a form that is sent.
          internals.sent!(at);
          el.dispatchEvent(new CustomEvent('fudic:result', { detail: value, bubbles: true, composed: true }));
        },
        (error: unknown) => {
          const status = statusOf(error);
          if (status !== undefined && form.$catches(status)) {
            keep(form, error as Refusal);
            stop();
            return;
          }
          if (isAbort(error)) return;
          // A handler takes it by cancelling it, as `@fudic:error` does: nobody did, the error page.
          const event = new CustomEvent('fudic:error', { detail: asError(error), bubbles: true, composed: true, cancelable: true });
          if (el.dispatchEvent(event)) void send!.unhandled?.(error);
        },
      );
    }),
  ];
  // The browser's own reset — a reset button, `form.reset()` — goes back to what was loaded, and
  // takes the errors away. It writes the elements AFTER this event, and before the next task: then
  // the model is put right and the fields are painted from it.
  offs.push(
    onSelf(el, 'reset', (event) => {
      setTimeout(() => {
        if (event.defaultPrevented) return;
        internalsOf(form as unknown as AnyNode).resetAll(true);
        repaint();
      });
    }),
  );
  // A link of `$issues()` painted by the author — in a component of his inside the form, or a
  // snippet — moves the focus as a summary's does. `composedPath`, because a component's link
  // reaches here retargeted to its host; the field is looked up in the FORM's tree, where it is.
  if (fields !== null) {
    const ids = new Set(Object.values(fields));
    offs.push(
      onSelf(el, 'click', (event) => {
        const link = event.composedPath().find((n): n is HTMLAnchorElement => n instanceof Element && n.localName === 'a');
        const href = link?.getAttribute('href') ?? '';
        if (!href.startsWith('#') || !ids.has(href.slice(1))) return;
        const id = href.slice(1);
        const field = (el.getRootNode() as Document | ShadowRoot).getElementById(id);
        if (field === null) return;
        event.preventDefault();
        field.focus();
        field.scrollIntoView({ block: 'center' });
      }),
    );
  }
  // Into the live region the author marked with `summary="@form"`. A text that changes INSIDE a
  // live region is announced; the same text changing outside one is not, which is why the
  // element exists in the markup before this runs, `aria-live` included.
  if (summary !== null) offs.push(bindSummary(summary, form, links));
  return undo(offs);
}
