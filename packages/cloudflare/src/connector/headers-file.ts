/**
 * The header plan of a group in Cloudflare's `_headers` (SDD-92 §4.4). Cloudflare's `*` is fudic's
 * `**`. Cloudflare sorts the rules by their paths, byte by byte, whatever the order of the file, and
 * applies every one that matches in that order: `! Name` removes what an earlier one set, and a
 * header set again is appended. So each rule clears first what an earlier one writes, and the most
 * specific rule has to sort last. It does, except for an app's home against its own `<base>*`:
 * `/` sorts before `/*`. There the general rule gives what the home also writes to `<base>:fudic*`,
 * which matches everything under the base but the base itself and sorts after `<base>*`. A file in a
 * folder that sorts before that rule (`/.well-known/x.json`) gets its own value back at
 * `<base>:fudic/x.json`, which sorts after it.
 *
 * The result is checked against the plan, path by path, as Cloudflare would apply it; a path it
 * would serve otherwise is `FUD1612`, as are more than 100 rules and lines of over 2000 characters.
 * A `Link` that does not fit is shortened instead: it only brings forward what the page asks for.
 */

import { headersAt, type HeaderPlan } from '@fudic/deploy';
import { FUD1612, type FudDiagnostic } from '@fudic/diagnostics';

export const MAX_RULES = 100;
export const MAX_LINE = 2000;

/** A placeholder: one path segment, so `<base>:fudic*` does not match `<base>`. */
const SEGMENT = ':fudic';

/** A fudic pattern as Cloudflare writes it: `/**` → `/*`. */
export const cloudflarePattern = (pattern: string): string => pattern.replace(/\*\*/gu, '*');

export interface HeadersFile {
  readonly text: string;
  readonly diagnostics: readonly FudDiagnostic[];
}

interface Rule {
  readonly pattern: string;
  /** `''` is a header turned off. */
  readonly headers: Readonly<Record<string, string>>;
}

/** A rule as Cloudflare applies it. */
interface Written {
  readonly pattern: string;
  readonly unset: readonly string[];
  readonly set: readonly (readonly [string, string])[];
}

const lower = (name: string): string => name.toLowerCase();

/** The order Cloudflare applies rules in: their paths, byte by byte. */
export const cloudflareOrder = (a: string, b: string): number => Buffer.compare(Buffer.from(a), Buffer.from(b));

/** What Cloudflare matches `pattern` against: `*` anything, `:name` one segment. */
function matcherOf(pattern: string): RegExp {
  const source = pattern
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/gu, '\\$&').replace(/:[A-Za-z]\w*/gu, '[^/]+'))
    .join('.*');
  return new RegExp(`^${source}$`, 'u');
}

/** The plan in Cloudflare's patterns; a base's `<base>*` gives what its home also writes to `<base>:fudic*`. */
function cloudflareRules(plan: HeaderPlan, paths: readonly string[]): readonly Rule[] {
  const rules = plan.rules.map((rule) => ({ pattern: cloudflarePattern(rule.pattern), headers: rule.headers }));
  return rules.flatMap((rule, index): readonly Rule[] => {
    const prefix = rule.pattern.slice(0, -1);
    const home = rule.pattern.endsWith('*') ? rules.slice(0, index).find((other) => other.pattern === prefix) : undefined;
    const homeNames = new Set(Object.keys(home?.headers ?? {}).map(lower));
    const entries = Object.entries(rule.headers);
    const shared = entries.filter(([name]) => homeNames.has(lower(name)));
    if (shared.length === 0) return [rule];
    const rest = entries.filter(([name]) => !homeNames.has(lower(name)));
    return [
      { pattern: `${prefix}${SEGMENT}*`, headers: Object.fromEntries(shared) },
      { pattern: rule.pattern, headers: Object.fromEntries(rest) },
      ...earlyFiles(plan, prefix, shared, paths),
    ];
  });
}

/**
 * The files of `paths` in a folder that sorts before `<base>:fudic*`, whose rules it would undo:
 * what the plan gives each for the headers of `shared`, where it is not what that rule says. The
 * pattern also takes a file of the same name in another folder; the check against the plan says so
 * when it would get another header.
 */
function earlyFiles(plan: HeaderPlan, base: string, shared: readonly (readonly [string, string])[], paths: readonly string[]): readonly Rule[] {
  const general = `${base}${SEGMENT}`;
  return paths.flatMap((path) => {
    const slash = path.indexOf('/', base.length);
    if (!path.startsWith(base) || slash < 0 || cloudflareOrder(path, general) > 0) return [];
    const planned = new Map(Object.entries(headersAt(plan, path)).map(([name, value]) => [lower(name), value]));
    const own = shared.flatMap(([name, value]) => {
      const wanted = planned.get(lower(name)) ?? '';
      return wanted === value ? [] : [[name, wanted] as const];
    });
    return own.length === 0 ? [] : [{ pattern: `${general}${path.slice(slash)}`, headers: Object.fromEntries(own) }];
  });
}

/** What Cloudflare sends for `path` with `rules`, applied in its order: lowercase name → value. */
function cloudflareHeaders(rules: readonly Written[], path: string): ReadonlyMap<string, string> {
  const sent = new Map<string, string>();
  for (const rule of rules) {
    if (!matcherOf(rule.pattern).test(path)) continue;
    for (const name of rule.unset) sent.delete(lower(name));
    // Cloudflare appends a header set again; here none is: a rule clears what any earlier one writes.
    for (const [name, value] of rule.set) sent.set(lower(name), value);
  }
  return sent;
}

/** The paths of `paths` Cloudflare would serve with another header than the plan's: `FUD1612`. */
function orderProblems(plan: HeaderPlan, rules: readonly Written[], paths: readonly string[], group: string): readonly FudDiagnostic[] {
  const wrong: { path: string; header: string }[] = [];
  for (const path of paths) {
    const planned = new Map(Object.entries(headersAt(plan, path)).map(([name, value]) => [lower(name), value]));
    const sent = cloudflareHeaders(rules, path);
    const header = [...new Set([...planned.keys(), ...sent.keys()])].find((name) => planned.get(name) !== sent.get(name));
    if (header !== undefined) wrong.push({ path, header });
  }
  const first = wrong[0];
  return first === undefined ? [] : [FUD1612({ problem: 'order', group, path: first.path, header: first.header, more: wrong.length - 1 })];
}

/**
 * The plan with every `Link` short enough for a line. What it names last goes: the modules of low
 * priority, which the `<head>` of the page names too.
 */
function withShortLinks(plan: HeaderPlan): HeaderPlan {
  const fit = ([name, value]: readonly [string, string]): readonly [string, string] => {
    if (lower(name) !== 'link') return [name, value];
    const hints = value.split(/,\s*(?=<)/u);
    while (`${name}: ${hints.join(', ')}`.length > MAX_LINE) hints.pop();
    return [name, hints.join(', ')];
  };
  return { ...plan, rules: plan.rules.map((rule) => ({ ...rule, headers: Object.fromEntries(Object.entries(rule.headers).map(fit)) })) };
}

/** `_headers` of `whole`, the group's plan, checked against it for each of `paths` it serves. */
export function headersFile(whole: HeaderPlan, group: string, paths: readonly string[]): HeadersFile {
  const plan = withShortLinks(whole);
  const lines: string[] = [];
  const diagnostics: FudDiagnostic[] = [];
  const written: Written[] = [];
  const earlier = new Set<string>();
  for (const rule of [...cloudflareRules(plan, paths)].sort((a, b) => cloudflareOrder(a.pattern, b.pattern))) {
    const entries = Object.entries(rule.headers);
    // What an earlier rule writes: cleared here, so this one's value is the only one.
    const unset = entries.filter(([name]) => earlier.has(lower(name))).map(([name]) => name);
    const set = entries.filter(([, value]) => value !== '');
    for (const [name] of set) earlier.add(lower(name));
    const body = entries.flatMap(([name, value]) => [...(unset.includes(name) ? [`  ! ${name}`] : []), ...(value === '' ? [] : [`  ${name}: ${value}`])]);
    if (body.length === 0) continue;
    written.push({ pattern: rule.pattern, unset, set });
    lines.push(rule.pattern, ...body);
    const longest = Math.max(...body.map((line) => line.trim().length));
    if (longest > MAX_LINE) diagnostics.push(FUD1612({ problem: 'line', group, pattern: rule.pattern, length: longest, max: MAX_LINE }));
  }
  if (written.length > MAX_RULES) diagnostics.push(FUD1612({ problem: 'rules', group, rules: written.length, max: MAX_RULES }));
  diagnostics.push(...orderProblems(plan, written, paths, group));
  return { text: lines.length === 0 ? '' : `${lines.join('\n')}\n`, diagnostics };
}
