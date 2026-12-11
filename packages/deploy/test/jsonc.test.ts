/** JSON with comments and trailing commas: Wrangler's `.jsonc` and `tsconfig.json`. */

import { describe, expect, it } from 'vitest';
import { parseJsonc, stripJsonc } from '../src/index.js';

describe('stripJsonc', () => {
  it('takes out line and block comments, and the commas before a closing bracket', () => {
    const text = '{\n  // the name\n  "name": "tienda", /* inline */\n  "flags": ["a", "b",],\n}\n';
    expect(JSON.parse(stripJsonc(text))).toEqual({ name: 'tienda', flags: ['a', 'b'] });
  });

  it('leaves what looks like a comment inside a string, and escaped quotes', () => {
    expect(parseJsonc('{ "url": "https://x.dev/*", "q": "say \\"hi\\" // not a comment" }')).toEqual({
      url: 'https://x.dev/*',
      q: 'say "hi" // not a comment',
    });
  });

  it('leaves a comma before a bracket inside a string', () => {
    expect(parseJsonc('{ "pattern": "a, ]", "other": "b,}", }')).toEqual({ pattern: 'a, ]', other: 'b,}' });
  });

  it('a comment at the end of the text, or a block never closed', () => {
    expect(parseJsonc('{ "a": 1 } // end')).toEqual({ a: 1 });
    expect(stripJsonc('{ "a": 1 } /* never closed')).toBe('{ "a": 1 } ');
  });
});
