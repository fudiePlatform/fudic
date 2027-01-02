import { untrack } from '@fudic/core';

/**
 * `fudic:files` — the files of a field have changed, and it was not the user: its form was reset, or
 * the page set its control. The browser says nothing of that, and a component that shows a list of
 * them has to know: `<input type="file" @fudic:files=@show>`. What the user chooses is its `input` and
 * its `change`, as always.
 *
 * It stays in the field: to the page, it is the component that speaks. And it is said from an `effect`, which
 * does not follow what whoever hears it reads.
 */
export function tellFiles(field: Element): void {
  untrack(() => field.dispatchEvent(new Event('fudic:files')));
}
