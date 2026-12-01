/**
 * The repairs of the typed pass: «Call count()» on a signal painted without its parentheses
 * (`FUD1156`, hallazgo 58), the parentheses written right after it.
 */

import { describe, expect, it } from 'vitest';
import { FUD1156 } from '@fudic/diagnostics';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { rangeOf } from '../../src/services/plugin.js';
import { signalActions } from '../../src/services/typed-actions.js';

describe('signalActions', () => {
  it('calls the signal as written, bare or in parentheses, and leaves other codes alone', () => {
    const source = '<output>@count</output><output>@(cart.total)</output>';
    const document = TextDocument.create('file:///x.fud', 'fud', 1, source);
    const at = (text: string) => ({ start: source.indexOf(text), end: source.indexOf(text) + text.length });
    const found = [
      FUD1156({ span: at('count'), name: 'count' }),
      FUD1156({ span: at('cart.total'), name: 'cart.total' }),
      { ...FUD1156({ span: at('count'), name: 'count' }), code: 'FUD1153' as const },
    ];
    const actions = signalActions(source, document, found, rangeOf);
    expect(actions.map((a) => a.title)).toEqual(['Call count()', 'Call cart.total()']);
    const edits = actions.map((a) => a.edit!.changes!['file:///x.fud']![0]!);
    expect(TextDocument.applyEdits(document, edits)).toBe('<output>@count()</output><output>@(cart.total())</output>');
  });
});
