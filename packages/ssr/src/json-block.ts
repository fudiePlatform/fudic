/**
 * The `<script type="application/json">` blocks a page publishes for the hydration runtime:
 * `fud-state`, `fud-tree` and `fud-bus` (SDD-15 §3.3–§3.5).
 *
 * A `<script>` holds raw text, so its content goes out UNESCAPED — which is what an
 * `application/json` payload needs, and exactly what makes escaping it here mandatory: a
 * `</script` inside any string of the payload closes the block, and everything after it is
 * markup. Hence `escapeJson` below, and hence it lives next to the only caller that could
 * forget it.
 */

import { escapeAttr } from '@fudic/dom';

/**
 * The characters that must not travel raw: `<`, and the two JavaScript line terminators that
 * JSON allows raw inside a string (U+2028, U+2029).
 */
const UNSAFE = new RegExp('[<\\u2028\\u2029]', 'gu');

/**
 * Escape a JSON text for embedding in a rawtext `<script>`, each character as its own
 * `\uXXXX` form.
 *
 * Every `<` goes. That one substitution neutralizes `</script`, `<script` and `<!--` at once
 * — the three sequences the HTML parser looks for inside a script — without touching the
 * validity of the JSON: `JSON.parse` gives back the original `<`, so the value the runtime
 * reads is character-for-character the value the server held.
 *
 * U+2028 and U+2029 go for the mirror reason: they are legal raw inside a JSON string and are
 * LINE TERMINATORS in JavaScript, so a payload carrying one is valid JSON that breaks the
 * moment anything reads the block as script.
 */
export function escapeJson(json: string): string {
  return json.replace(UNSAFE, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** A `<script type="application/json" id="...">` holding `value`, as HTML. */
export function jsonScript(id: string, value: unknown): string {
  return `<script type="application/json" id="${escapeAttr(id)}">${escapeJson(JSON.stringify(value))}</script>`;
}
