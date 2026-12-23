/**
 * What a render does to the attributes of one element, over the ordered map that holds them.
 *
 * The map keeps insertion order and a re-set overwrites in place, so the order an element's
 * attributes come out in is the order they were first set. Every operation here is the browser's,
 * written once: the server writes what `classList`, `style` and a spread would have left.
 */

import {
  attrsDiff,
  classDiff,
  classTokens,
  styleText,
  withDeclaration,
  type ClassDiff,
} from '@fudic/dom';

/** The attributes of one element, in the order they were first set. */
export type AttrMap = Map<string, string>;

/** The same diff the browser applies: the server writes once, so `prev` removes nothing. */
export function setAttrsOn(
  attrs: AttrMap,
  tag: string,
  next: readonly unknown[],
  prev: readonly unknown[] | undefined,
  except: readonly string[],
): void {
  const diff = attrsDiff(tag, next, prev, except);
  for (const name of diff.remove) attrs.delete(name);
  // The class goes in at its place by name, as every other attribute of a spread: a backend
  // that writes the spread from the type writes the same HTML.
  const after = diff.set.findIndex(([name]) => name > 'class');
  const [before, rest] = after === -1 ? [diff.set, []] : [diff.set.slice(0, after), diff.set.slice(after)];
  for (const [name, value] of before) attrs.set(name, value);
  applyClass(attrs, diff.class);
  for (const [name, value] of rest) attrs.set(name, value);
}

export function toggleClassOn(attrs: AttrMap, token: string, on: boolean): void {
  applyClass(attrs, on ? { remove: [], add: [token] } : { remove: [token], add: [] });
}

export function setStyleOn(attrs: AttrMap, property: string, value: unknown): void {
  const style = withDeclaration(attrs.get('style'), property, styleText(value));
  if (style === null) attrs.delete('style');
  else attrs.set('style', style);
}

export function swapClassOn(attrs: AttrMap, next: unknown, prev: unknown): void {
  applyClass(attrs, classDiff(next, prev));
}

/**
 * What a live property writes as markup (SDD-74 §4.4): `false` and nullish write nothing, `true`
 * writes the empty string, anything else its text.
 */
export function liveText(value: unknown): string | undefined {
  return value === false || value == null ? undefined : value === true ? '' : String(value);
}

/** The text of a `<textarea>`: the parser drops a first line feed, so one that starts with one gets another. */
export function textareaText(value: unknown): string {
  const text = liveText(value) ?? '';
  return text.startsWith('\n') ? `\n${text}` : text;
}

/**
 * A class change, as the browser's `classList` makes it: the tokens of the `class` attribute in
 * order, a new one at the end, and with none left no attribute at all.
 */
function applyClass(attrs: AttrMap, diff: ClassDiff): void {
  // A spread with no class leaves alone a `class=""` the element wrote, as the browser does.
  if (diff.remove.length === 0 && diff.add.length === 0) return;
  const tokens = classTokens(attrs.get('class') ?? '').filter((token) => !diff.remove.includes(token));
  for (const token of diff.add) if (!tokens.includes(token)) tokens.push(token);
  if (tokens.length === 0) attrs.delete('class');
  else attrs.set('class', tokens.join(' '));
}
