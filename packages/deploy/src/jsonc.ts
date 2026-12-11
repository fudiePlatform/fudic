/** JSON with comments and trailing commas, as Wrangler's `.jsonc` files and `tsconfig.json` are written. */

/** `text` without its comments and its trailing commas: plain JSON. Strings are kept as written. */
export function stripJsonc(text: string): string {
  let out = '';
  // Where in `out` the last comma outside a string is, while only blanks follow it.
  let comma = -1;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (char === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      out += text.slice(i, end + 1);
      comma = -1;
      i = end;
    } else if (char === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      out += '\n';
    } else if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
    } else {
      if ((char === '}' || char === ']') && comma >= 0) out = out.slice(0, comma) + out.slice(comma + 1);
      if (char === ',') comma = out.length;
      else if (!/\s/u.test(char)) comma = -1;
      out += char;
    }
  }
  return out;
}

/** A `.jsonc` file's object. */
export const parseJsonc = (text: string): Record<string, unknown> => JSON.parse(stripJsonc(text)) as Record<string, unknown>;
