/**
 * `style:prop=@value` (finding 6): one CSS property of an element, written from the view.
 *
 * The browser writes it with `el.style.setProperty`, the server into the `style` attribute; both
 * read the value through `styleText`, so they agree on what is written and on what is not.
 *
 * What is not written is what makes a dynamic `style=` an error (`FUD0915`): a value that can
 * fetch something — `url(…)`, `image-set(…)` and their kin — and one that could close the
 * declaration and open another (`;`, `{`, `}`). A property is a value, never a stylesheet.
 */

/** What can fetch a resource from a value, or break out of one declaration. */
const UNSAFE = /[;{}]|\b(?:url|image|image-set|cross-fade|element|expression)\s*\(/iu;

/**
 * The text a `style:` writes for `value`, or `null` to take the property off: `null`,
 * `undefined` and `false` take it off, as an omitted attribute (decision 21); so does an empty
 * value, and one `UNSAFE` refuses. Anything else is its text.
 */
export function styleText(value: unknown): string | null {
  if (value == null || value === false) return null;
  const text = String(value).trim();
  return text === '' || UNSAFE.test(text) ? null : text;
}

/**
 * The `style` attribute `attr` with `property` set to `text`, or taken off when `text` is
 * `null`; `null` when no declaration is left. The other declarations stay as they were written,
 * in their order: a `style:` owns its property and nothing else, as a `class:` owns its token.
 */
export function withDeclaration(attr: string | undefined, property: string, text: string | null): string | null {
  const name = property.startsWith('--') ? property : property.toLowerCase();
  const declarations = splitDeclarations(attr ?? '').filter((d) => nameOf(d) !== name);
  if (text !== null) declarations.push(`${name}: ${text}`);
  return declarations.length === 0 ? null : declarations.join('; ');
}

/** The declaration's property, as `withDeclaration` compares it. */
function nameOf(declaration: string): string {
  const colon = declaration.indexOf(':');
  const name = (colon === -1 ? declaration : declaration.slice(0, colon)).trim();
  return name.startsWith('--') ? name : name.toLowerCase();
}

/** The declarations of a `style` attribute, trimmed: split on the `;` outside quotes and parentheses. */
function splitDeclarations(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote !== null) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === ';' && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out.map((d) => d.trim()).filter((d) => d !== '');
}
