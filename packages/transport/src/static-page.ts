/**
 * A prerendered page served as it is: the same bytes on every visit, so a browser that has them
 * can be answered with a `304` (finding 107).
 *
 * A nonce cannot do that: new on every response, it changes the page. So what fudic stamped with
 * the nonce token is proved another way, and the element stays as the page wrote it:
 *
 *  - an inline `<script>` or `<style>`, classic or module: its hash goes in the policy;
 *  - an external `<script src>` and a `<link>` (a module preload): the policy's `'self'` lets them
 *    in, and what a script imports from this origin too. Behind `'strict-dynamic'` a browser
 *    ignores `'self'`, so such a page cannot go without its nonce (`staticPageHeadersFor`).
 *
 * In every case only the `nonce` attribute goes.
 */

import { NONCE_TOKEN } from './csp.js';
import { splitPolicy, staticPageHeadersFor, type ManifestHeaders } from './headers.js';

/** What a prerendered page is, once it needs no nonce. */
export interface StaticPage {
  readonly html: string;
  /** The hash sources (`'sha256-…'`) of its inline scripts, without repeats. */
  readonly scripts: readonly string[];
  /** The hash sources of its `<style>` elements, without repeats. */
  readonly styles: readonly string[];
  /** Whether it loads a script by URL: only a host source such as `'self'` lets that in. */
  readonly external: boolean;
  /** Whether it loads a script of its own origin (`/main.js`), which only `'self'` and the like let in. */
  readonly own: boolean;
  /** The origins of the scripts it loads from elsewhere (`https://widget.example`), without repeats. */
  readonly origins: readonly string[];
  /** A strong validator of `html`, quoted. */
  readonly etag: string;
}

const NONCE_ATTR = 'nonce';

/** A comment, or the start tag of an element that may carry the token. */
const TAG = /<!--[\s\S]*?(?:-->|$)|<(script|style|link)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/giu;

/** One attribute of a start tag: its name, its value (entities decoded) and its text as written. */
interface Attr {
  readonly name: string;
  readonly value: string;
  readonly raw: string;
}

const ATTR = /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gu;

function attrsOf(text: string): readonly Attr[] {
  return [...text.matchAll(ATTR)].map((m) => ({
    name: m[1]!.toLowerCase(),
    value: decode(m[2] ?? m[3] ?? m[4] ?? ''),
    raw: m[0],
  }));
}

/** The character references an attribute fudic writes can hold. */
function decode(value: string): string {
  return value.replace(/&(amp|quot|#39|lt|gt);/gu, (_, name: string) => ({ amp: '&', quot: '"', '#39': "'", lt: '<', gt: '>' })[name]!);
}

const carriesToken = (attr: Attr): boolean => attr.name === NONCE_ATTR && attr.value === NONCE_TOKEN;

/** A start tag of `name` with `attrs`, as written. */
const tag = (name: string, attrs: readonly Attr[]): string => `<${name}${attrs.map((a) => ` ${a.raw}`).join('')}>`;

function base64(bytes: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * The CSP hash source of the text of an element. The browser hashes the text as its parser left
 * it, and the parser turns every line break into `\n`.
 */
export async function hashSource(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text.replace(/\r\n?/gu, '\n')));
  return `'sha256-${base64(digest)}'`;
}

/**
 * The origin of a script URL that names one: `https://w.example/x.js` and `//w.example/x.js` give
 * `https://w.example` (a protocol-relative URL is the page's scheme, and a page with a CSP is
 * served over HTTPS). A path is of the page's own origin: `undefined`.
 */
function originOf(src: string): string | undefined {
  const match = /^(?:(https?):)?\/\/([^/?#]+)/iu.exec(src.trim());
  return match === null ? undefined : `${(match[1] ?? 'https').toLowerCase()}://${match[2]!.toLowerCase()}`;
}

/** `html` with every element that carries the nonce token proved without it. */
export async function staticPage(html: string): Promise<StaticPage | null> {
  const scripts: string[] = [];
  const styles: string[] = [];
  let external = false;
  let own = false;
  const origins = new Set<string>();
  let out = '';
  let from = 0;
  TAG.lastIndex = 0;
  for (let m = TAG.exec(html); m !== null; m = TAG.exec(html)) {
    const name = m[1]?.toLowerCase();
    if (name === undefined) continue;
    const attrs = attrsOf(m[2]!);
    if (name === 'link') {
      if (!attrs.some(carriesToken)) continue;
      out += html.slice(from, m.index) + tag(m[1]!, attrs.filter((a) => !carriesToken(a)));
      from = TAG.lastIndex;
      continue;
    }
    // A script or a style is raw text up to its end tag: nothing inside it is a tag.
    const end = new RegExp(`</${name}\\s*>`, 'giu');
    end.lastIndex = TAG.lastIndex;
    const close = end.exec(html);
    if (close === null) break;
    const body = html.slice(TAG.lastIndex, close.index);
    TAG.lastIndex = end.lastIndex;
    if (!attrs.some(carriesToken)) continue;
    const kept = attrs.filter((a) => !carriesToken(a));
    const src = kept.find((a) => a.name === 'src');
    if (src === undefined) (name === 'style' ? styles : scripts).push(await hashSource(body));
    else {
      external = true;
      const origin = originOf(src.value);
      if (origin === undefined) own = true;
      else origins.add(origin);
    }
    out += html.slice(from, m.index) + `${tag(m[1]!, kept)}${body}${close[0]}`;
    from = TAG.lastIndex;
  }
  out += html.slice(from);
  if (out.includes(NONCE_TOKEN)) return null;
  return { html: out, scripts: [...new Set(scripts)], styles: [...new Set(styles)], external, own, origins: [...origins], etag: await etagOf(out) };
}

/** A strong validator of `html`, quoted: the same bytes give the same tag on any host. */
export async function etagOf(html: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html));
  return `"${base64(digest).slice(0, 27).replace(/\+/gu, '-').replace(/\//gu, '_')}"`;
}

/** A prerendered page in the form the build writes it. */
export interface FinishedPage {
  readonly html: string;
  /**
   * Whether it goes as it is, its policy in its own `<meta>`: any file server serves it right. When
   * `false` it kept its nonce token, and only a server that fills a new nonce serves it.
   */
  readonly static: boolean;
  /** The hash sources of its inline scripts, when it goes as it is: what the app's header lets in. */
  readonly scripts: readonly string[];
}

/** The first element a `<meta>` policy has to come before: it only governs what follows it. */
const FIRST_RESOURCE = /<(?:script|style|link)[\s>/]/iu;

/** Where the policy goes: behind `<meta charset>`, else behind the first opening that comes before any resource. */
function metaPoint(html: string): number {
  const resource = FIRST_RESOURCE.exec(html)?.index ?? html.length;
  for (const opening of [/<meta\s[^>]*\bcharset\s*=[^>]*>/iu, /<head(?:\s[^>]*)?>/iu, /<html(?:\s[^>]*)?>/iu, /<!doctype[^>]*>/iu]) {
    const m = opening.exec(html);
    if (m !== null && m.index + m[0].length <= resource) return m.index + m[0].length;
  }
  return resource;
}

const attribute = (value: string): string => value.replace(/&/gu, '&amp;').replace(/"/gu, '&quot;');

/**
 * `html`, rendered with the nonce token, as a host that only serves files can serve it: without the
 * token, its inline scripts and styles proved by their hashes, and the part of `page.headers`'s
 * policy a `<meta>` can carry in a `<meta>` of its own, right behind `<meta charset>`. The rest of the
 * policy is the app's, the same for every page (`staticPageHeaders`).
 *
 * A page that cannot go without a nonce keeps its token: it loads a script only the nonce lets in
 * (`'strict-dynamic'`, or another origin the policy does not name), or a report-only policy asks for
 * a nonce, which no `<meta>` can carry.
 */
export async function finishPage(html: string, headers: ManifestHeaders): Promise<FinishedPage> {
  const kept: FinishedPage = { html, static: false, scripts: [] };
  const reportOnly = Object.entries(headers.page).find(([name]) => name.toLowerCase() === 'content-security-policy-report-only');
  if (reportOnly?.[1].includes('{nonce}') === true) return kept;
  const page = await staticPage(html);
  if (page === null) return kept;
  const policies = staticPageHeadersFor(headers, page);
  if (policies === null) return kept;
  const { meta } = splitPolicy(policies.get('content-security-policy') ?? '');
  if (meta === '') return { html: page.html, static: true, scripts: page.scripts };
  const at = metaPoint(page.html);
  const element = `<meta http-equiv="Content-Security-Policy" content="${attribute(meta)}">`;
  return { html: `${page.html.slice(0, at)}${element}${page.html.slice(at)}`, static: true, scripts: page.scripts };
}
