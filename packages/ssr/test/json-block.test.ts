/**
 * `jsonScript` / `escapeJson` — the `<script type="application/json">` a page publishes for
 * the hydration runtime (SDD-15 §3.3–§3.5).
 *
 * The subject is the one bug these blocks can have: `script` is rawtext, so its text is
 * serialized VERBATIM and a `</script` inside the payload would close the block and turn the
 * rest into markup.
 */
import { describe, expect, it } from 'vitest';
import { escapeJson, jsonScript } from '../src/json-block.js';

describe('jsonScript — the block as text, for the writer', () => {
  it('a typed, identified script holding the value', () => {
    expect(jsonScript('fud-tree', { 'app-card': ['app-button'] })).toBe(
      '<script type="application/json" id="fud-tree">{"app-card":["app-button"]}</script>',
    );
  });

  it('a hostile string cannot close the block, and the value survives', () => {
    const html = jsonScript('fud-state', [[0, 1], ['</script><img src=x>', 'a\u2028b']]);
    expect(html.match(/<\/script>/gu)).toHaveLength(1);
    const text = /id="fud-state">(.*?)<\/script>/su.exec(html)![1]!;
    expect(JSON.parse(text)).toEqual([[0, 1], ['</script><img src=x>', 'a\u2028b']]);
  });

  it('escapes the id as an attribute and the payload as JSON', () => {
    expect(jsonScript('a"b', '</script>')).toBe('<script type="application/json" id="a&quot;b">"\\u003c/script>"</script>');
  });
});

describe('escapeJson', () => {
  it('leaves an ordinary payload untouched', () => {
    expect(escapeJson('[[0,1],["hola"]]')).toBe('[[0,1],["hola"]]');
  });

  it('escapes every `<`, which is what neutralizes the three script sequences', () => {
    expect(escapeJson('"</script>"')).toBe('"\\u003c/script>"');
    expect(escapeJson('"<!--"')).toBe('"\\u003c!--"');
    expect(escapeJson('"<script"')).toBe('"\\u003cscript"');
  });

  it('escapes U+2028 and U+2029, JSON-legal and JS line terminators', () => {
    expect(escapeJson('"\u2028\u2029"')).toBe('"\\u2028\\u2029"');
  });

  it('the escape is a JSON escape, so the value survives the round trip', () => {
    const value = ['</script><img src=x onerror="alert(1)">', 'a\u2028b'];
    expect(JSON.parse(escapeJson(JSON.stringify(value)))).toEqual(value);
  });
});
