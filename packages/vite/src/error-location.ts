/**
 * Where an error was thrown, as the author wrote it: the first frame of its stack that is a file
 * of the project, relative to its root (`server/boom.ts:4:9`).
 *
 * The edge output is minified and carries its maps, and whoever runs it in Node turns source maps
 * on, so the stack already names the original files. What is left is to pick the frame that
 * matters — not the framework's, not a dependency's, not the bundle's — and say it short.
 */

import { fileURLToPath } from 'node:url';
import { relative, isAbsolute } from 'node:path';

/** A frame's file, line and column: `at f (file:3:7)` or `at file:3:7`. */
const FRAME = /^\s*at (?:.*?\()?(.+?):(\d+):(\d+)\)?\s*$/u;

/**
 * The project file, line and column `error` was thrown at, or `undefined` when none is one. An
 * error that wraps another (`cause`) — the prerender names the URL that failed — is asked for its
 * cause first: that is where the author's line is.
 */
export function errorLocation(error: unknown, root: string): string | undefined {
  if (!(error instanceof Error)) return undefined;
  return errorLocation(error.cause, root) ?? frameOf(error.stack ?? '', root);
}

/** The first frame of `stack` in a file of the project. */
function frameOf(stack: string, root: string): string | undefined {
  for (const line of stack.split('\n')) {
    const frame = FRAME.exec(line);
    if (frame === null) continue;
    const [, where, row, column] = frame;
    const file = where!.startsWith('file:') ? fileURLToPath(where!) : where!;
    if (!isAbsolute(file)) continue;
    const inside = relative(root, file);
    if (inside.startsWith('..') || isAbsolute(inside)) continue;
    const path = inside.replace(/\\/gu, '/');
    if (path.startsWith('node_modules/') || path.includes('/node_modules/') || path.startsWith('.fudic/')) continue;
    return `${path}:${row}:${column}`;
  }
  return undefined;
}
