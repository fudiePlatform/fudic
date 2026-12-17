/**
 * The headers of an app (SDD-84 §3.7): what `page.headers`, `sw.headers` and `assets.headers`
 * say, as the manifest carries them to the server, to the Service Worker and to a backend in any
 * language.
 *
 * There is no policy of fudic's here. What the files say is what goes out; the one thing a
 * responder adds is the value of each placeholder (`{nonce}`), new for each response. Filling it
 * is replacing a fixed text with another: one line in any language (§4.4). A prerendered page
 * served as it is fills `'nonce-{nonce}'` with its hashes instead (`staticPageHeadersFor`).
 */

export interface ManifestHeaders {
  /** Name → value, `{nonce}` still in it. */
  readonly page: Readonly<Record<string, string>>;
  readonly sw: Readonly<Record<string, string>>;
  /** Most specific first; `''` = not sent. */
  readonly assets: readonly AssetHeaders[];
  /**
   * What a page the build finished goes out with, its policy in a `<meta>` (`staticPageHeaders`
   * with the hashes of every such page). Written by the build once it has painted them.
   */
  readonly static?: Readonly<Record<string, string>>;
}

/** One block of `assets.headers`: its path pattern (without `base`) and its headers. */
export interface AssetHeaders {
  readonly pattern: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** The placeholders of a header value, by name; today only `nonce`. */
export const PLACEHOLDERS: readonly string[] = ['nonce'];

/** The values of the placeholders of one response. */
export interface PlaceholderValues {
  readonly nonce?: string;
}

/**
 * Every `{name}` of `value` with a value in `values`, filled. The function of the backends'
 * contract (§4.4): a fixed text replaced by another.
 */
export function fillPlaceholders(value: string, values: PlaceholderValues): string {
  let out = value;
  for (const name of PLACEHOLDERS) {
    const filling = values[name as keyof PlaceholderValues];
    if (filling !== undefined) out = out.split(`{${name}}`).join(filling);
  }
  return out;
}

/** Whether the page headers ask for a nonce: some value holds `{nonce}`. */
export function wantsNonce(headers: ManifestHeaders): boolean {
  return Object.values(headers.page).some((value) => value.includes('{nonce}'));
}

/** The page headers of one response, every `{name}` filled from `values`. */
export function pageHeadersFor(headers: ManifestHeaders, values: PlaceholderValues): Headers {
  const out = new Headers();
  for (const [name, value] of Object.entries(headers.page)) out.set(name, fillPlaceholders(value, values));
  return out;
}

/** The source that `{nonce}` stands in, and the one a prerendered page replaces with its hashes. */
const NONCE_SOURCE = "'nonce-{nonce}'";

/** The hashes of a page: what `'nonce-{nonce}'` becomes in a page served as it is. */
export interface PageHashes {
  readonly scripts: readonly string[];
  readonly styles: readonly string[];
  /** Whether the page loads a script by URL, which only a host source such as `'self'` lets in. */
  readonly external: boolean;
  /** Whether one of those scripts is of the page's own origin: only `'self'`, `*` or `https:` lets it in. */
  readonly own: boolean;
  /** The origins of the scripts it loads from elsewhere: only a source that names them lets them in. */
  readonly origins: readonly string[];
}

/** The hashes each directive proves its elements with: a `default-src` stands in for both. */
function hashesFor(directive: string, page: PageHashes): readonly string[] {
  if (directive === 'script-src' || directive === 'script-src-elem') return page.scripts;
  if (directive === 'style-src' || directive === 'style-src-elem') return page.styles;
  if (directive === 'default-src') return [...page.scripts, ...page.styles];
  return [];
}

const CSP_HEADERS: ReadonlySet<string> = new Set(['content-security-policy', 'content-security-policy-report-only']);

/**
 * A CSP with every `'nonce-{nonce}'` replaced by the hashes of `page`. A directive left without
 * any loses its `'unsafe-inline'` too: the nonce kept it ignored, and without one it would let
 * any inline element in.
 */
export function hashPolicy(csp: string, page: PageHashes): string {
  return csp
    .split(';')
    .map((part) => {
      const words = part.trim().split(/\s+/u);
      if (!words.includes(NONCE_SOURCE)) return part;
      const hashes = hashesFor(words[0]!.toLowerCase(), page);
      const sources = words.slice(1).flatMap((word) => (word === NONCE_SOURCE ? hashes : [word]));
      const kept = hashes.length === 0 ? sources.filter((word) => word !== "'unsafe-inline'") : sources;
      return `${/^\s*/u.exec(part)![0]}${[words[0]!, ...kept].join(' ')}`;
    })
    .join(';');
}

/**
 * The sources the browser checks a `<script src>` against: the first of its directives `csp` has.
 * `undefined` without any of them, and then every script gets in.
 */
function scriptSources(csp: string): readonly string[] | undefined {
  const directives = new Map(csp.split(';').map((part) => {
    const [name = '', ...sources] = part.trim().split(/\s+/u);
    return [name.toLowerCase(), sources] as const;
  }));
  return directives.get('script-src-elem') ?? directives.get('script-src') ?? directives.get('default-src');
}

/**
 * Whether a source lets in a script of `origin` (`https://w.example`): `*`, its scheme, or a host
 * source for its host (and port), with or without the scheme, `*.` matching any subdomain. Paths
 * and port wildcards are not looked at: the page is served with its nonce whenever this says no,
 * so a no to a source that would have let the script in costs a `304`, never a broken page.
 */
function allows(source: string, origin: string): boolean {
  const [scheme, host] = origin.split('://') as [string, string];
  if (source === '*' || source.toLowerCase() === `${scheme}:`) return true;
  if (source.startsWith("'")) return false;
  const [, sourceScheme, sourceHost] = /^(?:([a-z][a-z0-9+.-]*):\/\/)?([^/]*)/iu.exec(source)!;
  if (sourceScheme !== undefined && sourceScheme.toLowerCase() !== scheme) return false;
  const want = sourceHost!.toLowerCase();
  return want.startsWith('*.') ? host.endsWith(want.slice(1)) : host === want;
}

/**
 * Whether the scripts a prerendered page loads by URL still get in once their nonce is gone: those
 * of its own origin by `'self'` (behind `'strict-dynamic'` a browser ignores it and every host), and
 * those of another origin by a source that names it.
 */
function letsInWithoutNonce(csp: string, page: PageHashes): boolean {
  const sources = scriptSources(csp);
  if (sources === undefined) return true;
  if (sources.includes("'strict-dynamic'")) return false;
  // The page's own host is not known here, and a page with a policy is served over HTTPS.
  if (page.own && !sources.some((source) => ["'self'", '*', 'https:'].includes(source.toLowerCase()))) return false;
  return page.origins.every((origin) => sources.some((source) => allows(source, origin)));
}

/**
 * The page headers of a prerendered page served as it is, its hashes where `page.headers` says
 * `'nonce-{nonce}'`. `null` when the page cannot go without a nonce: it loads a script by URL that
 * only the nonce lets in, because the policy has `'strict-dynamic'` or does not name its origin.
 */
export function staticPageHeadersFor(headers: ManifestHeaders, page: PageHashes): Headers | null {
  const out = new Headers();
  for (const [name, value] of Object.entries(headers.page)) {
    if (!CSP_HEADERS.has(name.toLowerCase())) {
      out.set(name, value);
      continue;
    }
    if (page.external && value.includes(NONCE_SOURCE) && !letsInWithoutNonce(value, page)) return null;
    out.set(name, hashPolicy(value, page));
  }
  return out;
}

/** The directives a browser ignores in a `<meta>` policy: only a header carries them. */
const HEADER_ONLY: ReadonlySet<string> = new Set(['frame-ancestors', 'report-uri', 'sandbox']);

/** A policy in two: what a page's `<meta>` can carry, and what only a header can. Either may be `''`. */
export interface SplitPolicy {
  readonly meta: string;
  readonly header: string;
}

/** `csp` split by directive: `frame-ancestors`, `report-uri` and `sandbox` to the header, the rest to the `<meta>`. */
export function splitPolicy(csp: string): SplitPolicy {
  const meta: string[] = [];
  const header: string[] = [];
  for (const part of csp.split(';')) {
    const directive = part.trim();
    if (directive === '') continue;
    (HEADER_ONLY.has(directive.split(/\s+/u)[0]!.toLowerCase()) ? header : meta).push(directive);
  }
  return { meta: meta.join('; '), header: header.join('; ') };
}

/** The directives that guard against an injected script: in the header too, so it is strict on its own. */
const GUARDS: ReadonlySet<string> = new Set(['script-src', 'script-src-elem', 'object-src', 'base-uri']);

/** The guards of `csp`, `'nonce-{nonce}'` filled with `scripts`: the hashes of every page of the app. */
function guardsOf(csp: string, scripts: readonly string[]): string {
  const guards = csp
    .split(';')
    .map((part) => part.trim())
    .filter((directive) => GUARDS.has(directive.split(/\s+/u)[0]!.toLowerCase()));
  return hashPolicy(guards.join('; '), { scripts, styles: [], external: false, own: false, origins: [] });
}

/**
 * What every response of a page that carries its policy in a `<meta>` goes out with: `page.headers`,
 * its `Content-Security-Policy` cut to what only a header carries (gone when nothing is left).
 * The same for every page of the app, so a host serves it with one rule.
 *
 * With `scripts`, the hashes of the inline scripts of every such page, the header also carries the
 * guards of the policy (`script-src`, `object-src`, `base-uri`) with those hashes: a policy strict
 * on its own, as Lighthouse asks of a page whose policy is in a `<meta>`. The browser enforces both,
 * so a script runs only if the page's own `<meta>` lets it in: a page allows nothing another uses.
 */
export function staticPageHeaders(headers: ManifestHeaders, scripts?: readonly string[]): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers.page)) {
    if (name.toLowerCase() !== 'content-security-policy') {
      out[name] = value;
      continue;
    }
    const { header } = splitPolicy(value);
    const policy = [scripts === undefined ? '' : guardsOf(value, scripts), header].filter((part) => part !== '').join('; ');
    if (policy !== '') out[name] = policy;
  }
  return out;
}

/** `/assets/**` matches `/assets/a/b.png`; `*` does not cross a `/`. The pattern of `sw.json`. */
export function globMatches(pattern: string, pathname: string): boolean {
  const source = pattern
    .split('**')
    .map((part) =>
      part
        .split('*')
        .map((s) => s.replace(/[.+?^${}()|[\]\\]/gu, '\\$&'))
        .join('[^/]*'),
    )
    .join('.*');
  return new RegExp(`^${source}$`, 'u').test(pathname);
}

/** How specific a pattern is: a path without wildcards beats any pattern; then, its literal characters. */
function specificity(pattern: string): number {
  const literal = pattern.replace(/\*/gu, '').length;
  return pattern.includes('*') ? literal : Number.MAX_SAFE_INTEGER;
}

/** The rules of `assets.headers`, most specific first; a tie keeps the order of the file. */
export function orderAssetRules<R extends { readonly pattern: string }>(rules: readonly R[]): readonly R[] {
  return [...rules].sort((a, b) => specificity(b.pattern) - specificity(a.pattern));
}

/**
 * What `assets` decides for `path` (without `base`): for each name, the value of the most specific
 * rule that matches, `''` included — a header that must NOT go out, even if the host's static
 * server would write its own.
 */
export function assetDecisionsFor(headers: ManifestHeaders, path: string): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  const decided = new Set<string>();
  for (const rule of headers.assets) {
    if (!globMatches(rule.pattern, path)) continue;
    for (const [name, value] of Object.entries(rule.headers)) {
      const key = name.toLowerCase();
      if (decided.has(key)) continue;
      decided.add(key);
      out[name] = value;
    }
  }
  return out;
}

/** What `assets` says for `path` (without `base`): the winner per name, the empty ones dropped. */
export function assetHeadersFor(headers: ManifestHeaders, path: string): Readonly<Record<string, string>> {
  return Object.fromEntries(Object.entries(assetDecisionsFor(headers, path)).filter(([, value]) => value !== ''));
}
