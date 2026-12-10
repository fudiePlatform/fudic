import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** Parameters of `FUD0907`. */
export interface FUD0907Params extends SourceInput {
  /** The name the view reads; `props` and `children`, which React gives, get their own reason. */
  readonly name?: string;
}

/** Why a name React provides is not one in fudic (SDD-62). */
const REACT_REASONS: ReadonlyMap<string, string> = new Map([
  ['props', '`props` is a function in `@code`: read the destructured name'],
  ['children', 'use a `<slot>` for the content between the tags'],
]);

/**
 * Globals only the browser has (finding 94). Declaring them in `@code` or computing them in
 * `load()`, which the general reason proposes, does not apply: the server renders the view too.
 */
const BROWSER_GLOBALS: ReadonlySet<string> = new Set([
  'window',
  'document',
  'navigator',
  'location',
  'history',
  'screen',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'customElements',
  'matchMedia',
  'getComputedStyle',
  'requestAnimationFrame',
  'innerWidth',
  'innerHeight',
  'devicePixelRatio',
]);

/** Why the view cannot read `name`. */
function reasonFor(name: string): string {
  const react = REACT_REASONS.get(name);
  if (react !== undefined) return react;
  if (BROWSER_GLOBALS.has(name)) {
    return `\`${name}\` exists only in the browser: start with a fixed value and set the real one in \`afterHydrate\` or an \`effect\``;
  }
  return 'the only global is `undefined`; declare or import the rest in `@code`';
}

/** A name the view reads that the file and the template do not provide; the only global is `undefined` (SDD-51, SDD-61). */
export const FUD0907 = (p: FUD0907Params): SourceDiagnostic => {
  const reason = reasonFor(p.name ?? '');
  return source('FUD0907', 'error', `this name is not available to the view: ${reason}`, p);
};
