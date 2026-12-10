/**
 * An edit of a project's `fudic.json` (BUG-50 §4.6, §4.7): `globalStyles` from `g style`,
 * `locales` from `add i18n`. The file is small and the CLI wrote it, so it is rewritten whole,
 * keys in the order they were, two spaces as `fudic new` writes them — and a value written on one
 * line stays on one line, so the edit shows only what changed (CLI-30).
 */

import { CONFIG_FILE } from '@fudic/config';
import { joinPosix } from '../paths.js';
import type { ReadIo } from '../io.js';
import type { FileChange } from '../types.js';
import type { Target } from './target.js';

/** The `fudic.json` of `target` as an object. It read, or `resolveTarget` would have failed. */
export function readConfigObject(target: Target, io: ReadIo): Record<string, unknown> {
  return JSON.parse(io.read(joinPosix(target.path, CONFIG_FILE))) as Record<string, unknown>;
}

/** The change that writes `next` as the `fudic.json` of `target`. */
export function configChange(target: Target, next: Readonly<Record<string, unknown>>, io: ReadIo): FileChange {
  const before = io.read(joinPosix(target.path, CONFIG_FILE));
  return { kind: 'modify', path: joinPosix(target.dir, CONFIG_FILE), contents: formatConfig(next, before), before };
}

/**
 * `next` as JSON with two spaces, except the objects and arrays `before` had on one line, and a
 * new list of plain values (`"locales": ["en", "es"]`), which go on one line.
 */
export function formatConfig(next: Readonly<Record<string, unknown>>, before: string): string {
  const keys = Object.entries(next).map(([key, value]) => {
    const name = JSON.stringify(key);
    const text = oneLine(value, name, before) ? inline(value as object) : JSON.stringify(value, null, 2).replace(/\n/gu, '\n  ');
    return `  ${name}: ${text}`;
  });
  return `{\n${keys.join(',\n')}\n}\n`;
}

/** Whether `value`, under the key `name`, is written on one line. */
function oneLine(value: unknown, name: string, before: string): boolean {
  if (value === null || typeof value !== 'object') return false;
  const at = before.indexOf(`${name}:`);
  if (at === -1) return Array.isArray(value) && value.every((item) => item === null || typeof item !== 'object');
  // Its opening bracket and its closing one on the same line.
  const line = before.slice(at, before.indexOf('\n', at) === -1 ? undefined : before.indexOf('\n', at));
  return /[[{].*[\]}]/u.test(line);
}

/** `{ "a": "b" }` and `["a", "b"]`, the way `fudic new` writes them. */
function inline(value: object): string {
  if (Array.isArray(value)) return `[${value.map((item) => JSON.stringify(item)).join(', ')}]`;
  const entries = Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${JSON.stringify(item)}`);
  return entries.length === 0 ? '{}' : `{ ${entries.join(', ')} }`;
}
