/**
 * `FudicControlElement` — the base of a control-component (SDD-34 §3.3, §4.5).
 *
 * A component whose `<template shadowrootmode="open" formassociated>` carries the marker
 * extends this instead of `FudicElement`, and what it gains is the three things the standard
 * only grants a form-associated custom element:
 *
 * - **`static formAssociated = true`**, read by the browser when the class is DEFINED. That is
 *   why the marker cannot be anything but a compile-time decision: there is no declarative
 *   form of it, and this SDD does not pretend to invent one — it decides which class the emit
 *   extends, nothing more.
 * - **`ElementInternals`**, created in the constructor because that is the only moment
 *   `attachInternals()` may be called.
 * - **`delegatesFocus`** on its shadow root, without which a click on a `<label for>` outside
 *   the component moves the focus to the host and not to the `<input>` inside it. It carries
 *   the CLICK and the FOCUS, and nothing else: the input's NAME and DESCRIPTION do not cross a
 *   shadow boundary by focus. Those are carried by the bridge the component's author writes
 *   (`shadowrootreferencetarget`) and by the relay below (BUG-42 §4.8).
 *
 * It lives in `@fudic/forms` and not in `@fudic/core`, and that is a direction of dependency
 * rather than a filing decision: this base needs the type `Control<T>`, so `forms` depends on
 * `core` and never the other way round.
 *
 * **The control is picked up from the props, structurally.** §3.3 says the emit writes it, and
 * the emit cannot: what it emits is a STATIC factory, with no instance code to assign a field
 * in. What it does emit is the crossing — the reference the parent named with
 * `control="@f.body"` (decision 112) — into the same positional payload every prop travels in.
 * So the base finds it there, by the shape of a `Control<T>`, and wires the internals to it.
 * That keeps the compiler out of a coupling it does not need: the emit crosses a value, and
 * what the child makes of it is the child's.
 *
 * **Without a control it is a native field**, and that is `FudicFieldElement` (`field-element.ts`):
 * the emit extends it when the control is optional, and nobody else downloads it.
 */

import { FudicElement, effect, type Cleanup } from '@fudic/core';
import { chosenIn, isMany } from './choices.js';
import { isCells, textIn } from './cells.js';
import { fieldIn, isFieldTarget, sendOnEnter, type FieldTarget, type NativeField } from './field.js';
import { placesOf, rangesOf } from './ranges.js';
import { RELAYED, relay } from './relay.js';
import type { Control } from './types.js';

/**
 * Whether a crossed value is a `Control<T>`.
 *
 * Structural, and it has to be: what arrives is a value in a positional payload, and the
 * payload carries no schema (SDD-15 §4.2). A control is a callable with `set` and `touch` on
 * it — no other shape this package produces answers to all three.
 */
function isControl(value: unknown): value is Control<unknown> {
  if (typeof value !== 'function') return false;
  const candidate = value as Partial<Control<unknown>>;
  return typeof candidate.set === 'function' && typeof candidate.touch === 'function';
}

/**
 * A control's value as the platform takes it in `setFormValue` (hallazgo 25), so an outside
 * `<form>` gets what a native field would have sent: a file as the `File`, a list as one entry
 * per element under the host's `name`, a `false` as nothing (an unticked box sends nothing), a
 * date as ISO text, and anything else as its text.
 */
export function formValueOf(value: unknown, name: string | null): File | string | FormData | null {
  if (value === null || value === undefined || value === false) return null;
  if (value instanceof File) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    // Without a name a list has nowhere to go, as a nameless native field sends nothing.
    if (name === null) return null;
    const entries = new FormData();
    for (const item of value) entries.append(name, item instanceof File ? item : String(item));
    return entries;
  }
  return String(value);
}

export abstract class FudicControlElement extends FudicElement {
  /** Read by the browser when the class is defined — which is why the marker is compile-time. */
  static readonly formAssociated = true;

  /** `ElementInternals`, created in the constructor: the only moment it can be. */
  protected readonly internals: ElementInternals;

  /** The node the parent crossed. Filled from the payload as the instance comes alive. */
  protected control: Control<unknown> | null = null;

  #wiring: Cleanup | null = null;

  /** Whether the field was disabled by its own component, before a `<fieldset>` disabled it too. */
  #ownDisabled: boolean | null = null;

  /** What it follows now: a field inside an `@if` goes away, and another one comes. */
  #taken: FieldTarget | null = null;

  /** Watches the host attributes the relay carries, and whether its field is still the same. */
  #watch: MutationObserver | null = null;

  constructor() {
    super();
    this.internals = this.attachInternals();
  }

  /**
   * `delegatesFocus`, so a click on an outside `<label for>` lands in the `<input>`. The bridge
   * — `referenceTarget`, the same one the server wrote — comes from the base, as for any
   * component.
   *
   * The base reads this init when it hydrates, too: a browser that ignored the server's
   * `shadowrootdelegatesfocus` gets the delegation from script instead (SDD-83 §4.6), so a form
   * works at Baseline «widely» without asking anything of its author.
   */
  protected override shadowInit(): ShadowRootInit {
    return { ...super.shadowInit(), delegatesFocus: true };
  }

  override h(props: readonly unknown[]): void {
    super.h(props);
    this.#start(props);
    this.#follow();
  }

  override c(props: readonly unknown[]): void {
    super.c(props);
    this.#start(props);
    this.#follow();
  }

  /** Created at runtime, the host may only now be in the tree its labels and markers live in. */
  override connectedCallback(): void {
    super.connectedCallback();
    // As in the base: connected before its upgrade runs the constructor, as a field inside another is.
    if (!(#wiring in this)) return;
    this.#attach();
    this.#relay();
  }

  /**
   * An update may bring a different node — a parent that swapped which control this component
   * edits — so the wiring is redone. It is idempotent: the previous effects are torn down
   * first, and a payload that does not carry a control leaves the current one alone.
   *
   * The array is SPARSE on this path (BUG-18 §4.1): a hole means «unchanged», so a payload
   * with no control in it is not a payload that cleared it.
   */
  override u(props: readonly unknown[]): void {
    const crossed = props.some(isControl);
    super.u(props);
    if (crossed) this.#wire(props);
    else this.moved();
  }

  /** The value of its field, as a native one gives it. Of a group of radios, the one chosen; of two sliders, `20,80`; of several boxes, `a,b`; of a text in cells, all of it. */
  get value(): string {
    const field = this.field();
    const target = this.target();
    if (target !== null && isCells(target)) return textIn(target);
    if (target !== null && isMany(target)) return chosenIn(target).join();
    if (field?.type === 'range') return placesOf(field as HTMLInputElement).join();
    return field === null || (field !== this.target() && !this.checked) ? '' : field.value;
  }

  /** Whether its box is ticked, as a native one says it. */
  get checked(): boolean {
    return (this.field() as Partial<HTMLInputElement> | null)?.checked === true;
  }

  /** The browser calls it when a `<fieldset>` around it, or its own attribute, disables it. */
  formDisabledCallback(disabled: boolean): void {
    const field = this.target();
    if (field === null) return;
    this.#ownDisabled ??= field.disabled;
    field.disabled = disabled || this.#ownDisabled;
    if (field.type === 'range') for (const range of rangesOf(field as HTMLInputElement)) range.disabled = field.disabled;
    if (!disabled) this.#ownDisabled = null;
    if (this.control === null) this.moved();
  }

  /** Follows its field, when nobody has crossed a control. Here nobody does: a control is required. */
  protected followField(_target: FieldTarget): Cleanup | null {
    return null;
  }

  /** Something other than the user has moved the field, and there is no control. */
  protected moved(): void {}

  /** What its author named as the target of the bridge: its field, the group of its radios, or `null`. */
  protected target(): FieldTarget | null {
    const id = this.#fieldId();
    const target = id === null ? null : (this.shadowRoot?.getElementById(id) ?? null);
    return isFieldTarget(target) ? target : null;
  }

  /** The native field inside: of a group of radios, the one that speaks for them. */
  protected field(): NativeField | null {
    const target = this.target();
    return target === null ? null : fieldIn(target);
  }

  /** Another field has taken the place of the one it followed, or none has. */
  protected retaken(): void {}

  /** Follows its control, or without one its field; and tells the page of a `change`. */
  #start(props: readonly unknown[]): void {
    this.#wire(props);
    this.#take();
    this.#attach();
  }

  /** The field is not the one it followed: what was heard of that one is heard of this one. */
  #retake(): void {
    if (this.target() === this.#taken) return;
    this.#take();
    if (this.control === null) {
      this.#unwire();
      this.internals.setFormValue(null);
      this.internals.setValidity({});
      this.#attach();
    }
    this.retaken();
    this.#relay();
  }

  #take(): void {
    const field = this.target();
    this.#taken = field;
    if (field === null) return;
    // It does not cross the shadow boundary, unlike `input`: the page would never hear it.
    field.addEventListener('change', () => this.dispatchEvent(new Event('change', { bubbles: true })));
    // Where there is no bridge, pressing a `<label for>` of the page presses the host and nothing in
    // it. A field of text only needs the focus, that is delegated; a box has to be pressed.
    // A group is not one box: its label names it and presses none of its radios.
    if (/^(checkbox|radio)$/u.test(field.type)) {
      this.addEventListener('click', (event) => {
        if (event.composedPath()[0] === this && field === this.#taken) field.click();
      });
    }
    sendOnEnter(this.internals, field);
  }

  /** Follows what there is to follow, once: a host that is moved leaves the page and comes back. */
  #attach(): void {
    if (this.#wiring !== null) return;
    if (this.control !== null) {
      this.#followControl(this.control);
      return;
    }
    const target = this.target();
    if (target !== null) this.#wiring = this.followField(target);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (#wiring in this) this.#unwire();
  }

  /**
   * The FIELD: the element its author named with `shadowrootreferencetarget` (decision 132). It
   * is where the bridge points and where the relay carries the name and the description. No
   * bridge, no relay.
   */
  #fieldId(): string | null {
    return (this.constructor as typeof FudicControlElement).referenceTarget;
  }

  /** Relays now, and again whenever the host changes what it says of itself. */
  #follow(): void {
    this.#relay();
    if (this.#watch !== null) return;
    this.#watch = new MutationObserver((records) => {
      if (records.some((record) => record.type === 'attributes')) this.#relay();
      this.#retake();
    });
    if (this.shadowRoot !== null) this.#watch.observe(this.shadowRoot, { childList: true, subtree: true });
    this.#watch.observe(this, { attributes: true, attributeFilter: [...RELAYED] });
  }

  /**
   * What the host says, carried to the field (BUG-42 §4.8). Its labels too, where the browser has a
   * bridge as well: the name is said once, because a reference replaces the `<label>` instead of
   * adding to it, and what checks a page (axe, Lighthouse) does not know of the bridge.
   */
  #relay(): void {
    const id = this.#fieldId();
    const field = id === null ? null : (this.shadowRoot?.getElementById(id) ?? null);
    if (field === null) return;
    // Typed as a list of nodes, and every node in it is a `<label>`. There is no list where the bridge
    // goes to something no label can name, as a group.
    const labels = this.internals.labels as Iterable<Node> | null;
    relay(this, field, [...(labels ?? [])] as Element[]);
  }

  /**
   * The host's validity, exposed the way a native control exposes its own.
   *
   * A form-associated element keeps it in its `ElementInternals`, which nobody outside can reach:
   * without this, the `<form>` that owns the host cannot tell it is the field that failed, and a
   * submit cannot send the focus into it (BUG-41).
   */
  get validity(): ValidityState {
    return this.internals.validity;
  }

  #unwire(): void {
    this.#wiring?.();
    this.#wiring = null;
  }

  /**
   * Follow the control with the two things `ElementInternals` exists for.
   *
   * `setFormValue` is what makes an OUTSIDE `<form>` — one belonging to an application that is
   * not fudic — pick the value up in its `FormData`. `setValidity` is what gives the host a
   * real `:invalid`, which is the only version of that state a stylesheet can rely on.
   *
   * The anchor of `setValidity` is `this`: a validity message with no anchor cannot be
   * reported, and the host is the element the user can be sent to.
   */
  #wire(props: readonly unknown[]): void {
    const control = props.find(isControl);
    if (control === undefined) return;
    this.#unwire();
    this.control = control;
    this.#attach();
  }

  #followControl(control: Control<unknown>): void {
    const offValue = effect(() => {
      const value = control();
      this.internals.setFormValue(formValueOf(value, this.getAttribute('name')));
    });
    const offValidity = effect(() => {
      // Worded as the author's marker words it: a `<form>` fudic does not bind still validates
      // natively, and its bubble should say what the page says, not the rule's code.
      if (control.errors() === null) this.internals.setValidity({});
      // An empty map has no text, and `setValidity` refuses a flag with an empty message.
      else this.internals.setValidity({ customError: true }, control.message() || 'invalid', this);
    });
    this.#wiring = () => {
      offValue();
      offValidity();
    };
  }
}
