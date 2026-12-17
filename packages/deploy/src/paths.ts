/** Paths as a command shows them to the person who ran it. */

import { isAbsolute, relative } from 'node:path';

/** `path` as a command run in `from` shows it: relative and with `/` inside `from`; as it is outside. */
export function shownPath(from: string, path: string): string {
  const rel = relative(from, path);
  return rel.startsWith('..') || isAbsolute(rel) ? path : rel.replace(/\\/gu, '/');
}
