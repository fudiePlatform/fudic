import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1612`. */
export type FUD1612Params =
  /** More rules than Cloudflare takes. */
  | { readonly problem: 'rules'; readonly group: string; readonly rules: number; readonly max: number }
  /** A line longer than Cloudflare takes. */
  | { readonly problem: 'line'; readonly group: string; readonly pattern: string; readonly length: number; readonly max: number }
  /** Cloudflare, applying the rules in the order of their paths, would send `path` another `header`. */
  | { readonly problem: 'order'; readonly group: string; readonly path: string; readonly header: string; readonly more: number };

const message = (p: FUD1612Params): string => {
  switch (p.problem) {
    case 'rules':
      return `the headers of group "${p.group}" need ${p.rules} rules in _headers, and Cloudflare takes ${p.max}: join rules of assets.headers`;
    case 'line':
      return `a header of ${p.pattern} in group "${p.group}" is a line of ${p.length} characters in _headers, and Cloudflare takes ${p.max}: shorten it`;
    case 'order': {
      const more = p.more === 0 ? '' : ` (and ${p.more} more)`;
      return `in group "${p.group}", Cloudflare applies the rules of _headers in the order of their paths and would send ${p.path} another ${p.header}${more}: give that path or pattern a name that does not start with a digit, "-" or "." right after its folder`;
    }
  }
};

/** The header plan of a group does not fit in Cloudflare's `_headers` (SDD-92 §4.4). */
export const FUD1612 = (p: FUD1612Params): ProjectDiagnostic => project('FUD1612', 'error', message(p));
