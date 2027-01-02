/**
 * The forms of the pages a test visits, as a browser has them.
 *
 * A browser makes its forms again with each page, and each starts with what the page came with
 * (`started`). A test file has one of each for all its pages, and it is the server's too: here the
 * ones a page fills are remembered, and put as the page that is shown brings them — or as they are
 * declared, when it brings none.
 */

import { asDeclared, onFilled, type AnyForm } from '@fudic/forms/contract';
import { started } from '@fudic/forms/dom';

const filled = new Map<string, AnyForm>();

/** From here on, the forms the pages fill are remembered. */
export function watchForms(): void {
  onFilled((name, form) => {
    filled.set(name, form);
  });
}

/**
 * Each of them as it is declared, which is how the server finds it to paint the next page. From
 * then on it is the test's again: what it writes in one is not touched.
 */
export function forgetForms(): void {
  for (const form of filled.values()) asDeclared(form);
  filled.clear();
}

/** Each of them, as the page that is the document now has it: a page that brings none leaves none. */
export function startForms(): void {
  for (const [name, form] of filled) started(name, form);
  if (document.getElementById('fud-forms') === null) forgetForms();
}
