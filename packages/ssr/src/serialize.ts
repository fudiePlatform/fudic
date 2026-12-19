/**
 * The escaping rules of server HTML (SDD-14 §3.2): text is escaped for text context (`& < >`),
 * attribute values for attribute context (`& "`), and a comment neutralizes an inner `-->`. The
 * writer applies the first two to every hole; they are handed on here for whoever composes HTML
 * as text, as a page's `<head>` does.
 */

import { escapeAttr, escapeText } from '@fudic/dom';

export { escapeAttr, escapeText };

/** Neutralize an inner `-->` so anchor comments (`<!--fud:if-->`) cannot break out. */
export function neutralizeComment(s: string): string {
  return s.replace(/-->/g, '--&gt;');
}
