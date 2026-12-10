/**
 * A prerendered page served as it is: the same bytes on every visit, so a browser that has them
 * can be answered with a `304` (finding 107).
 *
 * A nonce cannot do that: new on every response, it changes the page. So what fudic stamped with
 * the nonce token is proved instead by its hash, which the policy names and the browser checks:
 *
 *  - an inline `<script>` or `<style>`: its hash, and no `nonce` attribute;
 *  - a `<link>` (a module preload): only the attribute goes, `'strict-dynamic'` trusts its fetch;
 *  - a module script, external or inline: an inline loader that creates it (`loaderOf`), whose hash
 *    goes in the policy and whose script `'strict-dynamic'` trusts, with all it imports.
 *
 * Anything else that carries the token (a classic external script) cannot be proved by a hash:
 * the page is `null`, and goes out with a nonce as before.
 */

import { NONCE_TOKEN } from './csp.js';

/** What a prerendered page is, once it needs no nonce. */
export interface StaticPage {
  readonly html: string;
  /** The hash sources (`'sha256-…'`) of its inline scripts, without repeats. */
  readonly scripts: readonly string[];
  /** The hash sources of its `<style>` elements, without repeats. */
  readonly styles: readonly string[];
  /** Whether an external script became an `import`: only `'strict-dynamic'` trusts what it loads. */
  readonly imports: boolean;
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

/** A JSON string that cannot end the `<script>` it is written in. */
const literal = (value: string): string => JSON.stringify(value).replace(/</gu, '\\u003c');

/** What a loader puts in the script it creates: the URL of an external one, or the text of an inline one. */
type Load = { readonly src: string } | { readonly text: string };

/**
 * The inline script that stands in for a module script: it creates the script element itself,
 * with the same attributes, and its `src` or its text. Only that way does `'strict-dynamic'` trust
 * what it imports: a script the parser wrote, and every `import` and `import()` of it, counts as
 * written by the parser, and only a nonce let those in. An inline module keeps its hash: the
 * created script is still checked by it, and only its imports change hands.
 *
 * Under Trusted Types its `src` has to be a `TrustedScriptURL`, and its text a `TrustedScript`. The
 * loader makes the `fudic` policy, the one the page's runtime would make, and leaves it where the
 * runtime looks for it (`@fudic/dom`'s `trusted.ts`): a second `createPolicy('fudic')` would throw.
 * Where the policy cannot be made, the runtime could not make it either, and the value goes as a
 * string. `async` off, unless the page asked for it: the modules run in the order the page wrote them.
 */
function loaderOf(load: Load, attrs: readonly Attr[]): string {
  const set = attrs.map((a) => `s.setAttribute(${literal(a.name)},${literal(a.value)});`).join('');
  const put =
    'src' in load
      ? 's.src=g[k]?g[k].createScriptURL(u):u;'
      : 's.text=g[k]&&g[k].createScript?g[k].createScript(u):u;';
  return (
    '(function(){var g=globalThis,k=Symbol.for("fudic.trusted-types"),u=' +
    literal('src' in load ? load.src : load.text) +
    ',s=document.createElement("script");' +
    'if(!(k in g)&&g.trustedTypes)try{g[k]=g.trustedTypes.createPolicy("fudic",{createHTML:function(t){return t},createScript:function(t){return t},createScriptURL:function(t){return t}})}catch(e){}' +
    's.async=false;' +
    set +
    put +
    'document.currentScript.after(s)})();'
  );
}

/** `html` with every element that carries the nonce token proved by a hash; `null` when one cannot be. */
export async function staticPage(html: string): Promise<StaticPage | null> {
  const scripts: string[] = [];
  const styles: string[] = [];
  let imports = false;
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
    const module = name === 'script' && kept.find((a) => a.name === 'type')?.value.trim().toLowerCase() === 'module';
    let element: string;
    if (src === undefined && !module) {
      (name === 'style' ? styles : scripts).push(await hashSource(body));
      element = `${tag(m[1]!, kept)}${body}${close[0]}`;
    } else {
      // A classic script would not run the same as a module: the page keeps its nonce.
      if (!module) return null;
      let loader: string;
      if (src === undefined) {
        // The created script's text is checked by its hash, as the parser would have left it.
        const text = body.replace(/\r\n?/gu, '\n');
        scripts.push(await hashSource(text));
        loader = loaderOf({ text }, kept);
      } else {
        loader = loaderOf({ src: src.value }, kept.filter((a) => a !== src));
      }
      scripts.push(await hashSource(loader));
      imports = true;
      element = `<script>${loader}</script>`;
    }
    out += html.slice(from, m.index) + element;
    from = TAG.lastIndex;
  }
  out += html.slice(from);
  if (out.includes(NONCE_TOKEN)) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(out));
  const etag = `"${base64(digest).slice(0, 27).replace(/\+/gu, '-').replace(/\//gu, '_')}"`;
  return { html: out, scripts: [...new Set(scripts)], styles: [...new Set(styles)], imports, etag };
}
