/**
 * The header plan of a group in Cloudflare's `_headers` (SDD-92 §4.4). Cloudflare's `*` is fudic's
 * `**`; and `_headers` adds up every rule that matches instead of letting the most specific win, so
 * a header a more specific rule writes is cleared first with `! Name`, and a header it turns off is
 * only that. At most 100 rules and lines of 2000 characters (`FUD1612`).
 */

import type { HeaderPlan } from '@fudic/deploy';
import { FUD1612, type FudDiagnostic } from '@fudic/diagnostics';

export const MAX_RULES = 100;
export const MAX_LINE = 2000;

/** A fudic pattern as Cloudflare writes it: `/**` → `/*`. */
export const cloudflarePattern = (pattern: string): string => pattern.replace(/\*\*/gu, '*');

export interface HeadersFile {
  readonly text: string;
  readonly diagnostics: readonly FudDiagnostic[];
}

/** `_headers` of `plan`, the group's. */
export function headersFile(plan: HeaderPlan, group: string): HeadersFile {
  const lines: string[] = [];
  const diagnostics: FudDiagnostic[] = [];
  let rules = 0;
  plan.rules.forEach((rule, index) => {
    // What a less specific rule also writes: cleared here, so this one's value is the only one.
    const later = new Set(plan.rules.slice(index + 1).flatMap((other) => Object.keys(other.headers).map((n) => n.toLowerCase())));
    const body: string[] = [];
    for (const [name, value] of Object.entries(rule.headers)) {
      if (later.has(name.toLowerCase())) body.push(`  ! ${name}`);
      if (value !== '') body.push(`  ${name}: ${value}`);
    }
    if (body.length === 0) return;
    rules += 1;
    const pattern = cloudflarePattern(rule.pattern);
    lines.push(pattern, ...body);
    const longest = Math.max(...body.map((line) => line.trim().length));
    if (longest > MAX_LINE) diagnostics.push(FUD1612({ problem: 'line', group, pattern, length: longest, max: MAX_LINE }));
  });
  if (rules > MAX_RULES) diagnostics.push(FUD1612({ problem: 'rules', group, rules, max: MAX_RULES }));
  return { text: lines.length === 0 ? '' : `${lines.join('\n')}\n`, diagnostics };
}
