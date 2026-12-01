/**
 * The queries of a mounted component or page (§3.3): Testing Library's, run on the root and on
 * every shadow root below it (decision 8.1.4), so they find what the user sees. Plus `query`,
 * a CSS selector with the same reach, and `errorOf`, the error slot of a labelled control.
 */

import {
  queryAllByLabelText,
  queryAllByRole,
  queryAllByText,
  type ByRoleOptions,
} from '@testing-library/dom';

export type { ByRoleOptions };

/** What a test asks a mounted root. */
export interface Queries {
  getByRole(role: string, options?: ByRoleOptions): HTMLElement;
  getByLabelText(text: string | RegExp): HTMLElement;
  getByText(text: string | RegExp): HTMLElement;
  queryByRole(role: string, options?: ByRoleOptions): HTMLElement | null;
  /** Every element with the role; at least one, or it throws. */
  getAllByRole(role: string, options?: ByRoleOptions): HTMLElement[];
  getAllByLabelText(text: string | RegExp): HTMLElement[];
  getAllByText(text: string | RegExp): HTMLElement[];
  /** Every element with the role; `[]` when there is none. */
  queryAllByRole(role: string, options?: ByRoleOptions): HTMLElement[];
  queryAllByLabelText(text: string | RegExp): HTMLElement[];
  queryAllByText(text: string | RegExp): HTMLElement[];
  /** A CSS selector, also going down through shadow roots. */
  query(selector: string): Element | null;
  /** Every element the CSS selector finds, also through shadow roots, outermost root first. */
  queryAll(selector: string): Element[];
  /** The text of the `data-fud-err` slot of the control with that label, or `null` when empty. */
  errorOf(label: string | RegExp): string | null;
}

/** `root` and every shadow root under it, outermost first. */
function rootsOf(root: ParentNode): ParentNode[] {
  const out: ParentNode[] = [root];
  for (const el of root.querySelectorAll('*')) {
    if (el.shadowRoot !== null) out.push(...rootsOf(el.shadowRoot));
  }
  return out;
}

/** What `find` answers in every root under `root`. */
function across(root: ParentNode, find: (container: HTMLElement) => HTMLElement[]): HTMLElement[] {
  // Testing Library types its container as an element, and only ever calls what a shadow root
  // also has on it.
  return rootsOf(root).flatMap((container) => find(container as HTMLElement));
}

/** The one element `found` holds, or an error that says what was asked and what came back. */
function single(found: HTMLElement[], what: string): HTMLElement {
  if (found.length === 1) return found[0]!;
  throw new Error(
    found.length === 0 ? `Unable to find ${what}` : `Found ${String(found.length)} elements for ${what}, expected one`,
  );
}

/** `found`, unless it is empty: then an error that says what was asked. */
function some(found: HTMLElement[], what: string): HTMLElement[] {
  if (found.length === 0) throw new Error(`Unable to find ${what}`);
  return found;
}

/** The queries of `root`, reaching into the shadow roots below it. */
export function queriesOf(root: ParentNode): Queries {
  const byRole = (role: string, options?: ByRoleOptions): HTMLElement[] => across(root, (c) => queryAllByRole(c, role, options));
  const byLabel = (text: string | RegExp): HTMLElement[] => across(root, (c) => queryAllByLabelText(c, text));
  const byText = (text: string | RegExp): HTMLElement[] => across(root, (c) => queryAllByText(c, text));
  const role = (name: string): string => `an element with the role "${name}"`;
  const labelled = (text: string | RegExp): string => `an element labelled ${String(text)}`;
  const texted = (text: string | RegExp): string => `an element with the text ${String(text)}`;
  const getByLabelText = (text: string | RegExp): HTMLElement => single(byLabel(text), labelled(text));
  return {
    getByRole: (name, options) => single(byRole(name, options), role(name)),
    getByLabelText,
    getByText: (text) => single(byText(text), texted(text)),
    queryByRole: (name, options) => {
      const found = byRole(name, options);
      return found.length === 0 ? null : single(found, role(name));
    },
    getAllByRole: (name, options) => some(byRole(name, options), role(name)),
    getAllByLabelText: (text) => some(byLabel(text), labelled(text)),
    getAllByText: (text) => some(byText(text), texted(text)),
    queryAllByRole: byRole,
    queryAllByLabelText: byLabel,
    queryAllByText: byText,
    queryAll: (selector) => rootsOf(root).flatMap((container) => [...container.querySelectorAll(selector)]),
    query: (selector) => {
      for (const container of rootsOf(root)) {
        const found = container.querySelector(selector);
        if (found !== null) return found;
      }
      return null;
    },
    errorOf: (label) => {
      const control = getByLabelText(label);
      const home = control.getRootNode() as Document | ShadowRoot;
      const ids = (control.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
      // The slot the emit wires to the control: the element its `aria-describedby` names.
      const slot = ids.map((id) => home.getElementById(id)).find((el) => el !== null);
      if (slot === undefined) throw new Error(`The control labelled ${String(label)} has no error slot`);
      const text = slot!.textContent.trim();
      return text === '' ? null : text;
    },
  };
}
