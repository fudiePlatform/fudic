/**
 * The sliders of a field: one, or the two ends of a stretch, that are one value. The first is the field,
 * and the other goes beside it, inside the same element; with `hidden`, there is only one.
 *
 * The first end never goes past the second: the one that moves stops at the other.
 */

export const rangesOf = (field: HTMLInputElement): HTMLInputElement[] => [
  ...field.parentElement!.querySelectorAll<HTMLInputElement>('input[type="range"]:not([hidden])'),
];

/** Where they are, in their order. */
export const placesOf = (field: HTMLInputElement): number[] => rangesOf(field).map((range) => Number(range.value));

/** An amount with its unit, `20 €`. */
export const amount = (value: unknown, unit: string): string => (unit === '' ? String(value) : `${String(value)} ${unit}`);

/** Stops at the other end the one that has gone past it: the one that moved, or the first. */
export function keepOrder(field: HTMLInputElement, moved?: EventTarget | null): void {
  const last = rangesOf(field)[1];
  if (last === undefined || Number(field.value) <= Number(last.value)) return;
  if (moved === last) last.value = field.value;
  else field.value = last.value;
}
