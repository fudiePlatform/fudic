/**
 * The value a field STARTS with, for one that has no control: what the user writes in it is theirs,
 * and painting its component again does not take it away.
 *
 * The view says the value on every pass. The DOM already keeps what it said last, apart from what the
 * user has written: the default of the field, which is also what a reset goes back to. So the same
 * value said again is no news, and a different one replaces both.
 *
 * Its own piece: only a component that writes `value=` or `checked=` beside `control=` imports it.
 */

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** What the view said last, or the server painted. With no option marked, a list shows the first. */
function startOf(field: Field, name: 'value' | 'checked'): string | boolean {
  if (field.localName !== 'select') return name === 'checked' ? (field as HTMLInputElement).defaultChecked : (field as HTMLInputElement).defaultValue;
  const options = [...(field as HTMLSelectElement).options];
  return (options.findLast((option) => option.hasAttribute('selected')) ?? options[0])?.value ?? '';
}

/** Give `field` the value the view says, if it is not the one it started with. */
export function fieldStart(el: Node, name: 'value' | 'checked', value: unknown): void {
  const field = el as Field;
  // The server's reading: `true` is the empty value, `false` and `null` none.
  const next = name === 'checked' ? value !== false && value != null : typeof value === 'boolean' || value == null ? '' : String(value);
  if (startOf(field, name) === next) return;
  if (field.localName === 'select') {
    for (const option of (field as HTMLSelectElement).options) option.toggleAttribute('selected', option.value === next);
  } else {
    Object.assign(field, name === 'checked' ? { defaultChecked: next } : { defaultValue: next });
  }
  Object.assign(field, { [name]: next });
}
