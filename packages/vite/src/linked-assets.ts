/**
 * The files a `.fud` links, and the one place that names them.
 *
 * A build of this framework is not one build: the host bundles the client graph, the link
 * pass bundles what the Service Worker loads, and the edge pass bundles what renders a page
 * in Node. Each of them compiles the same `.fud`, so each of them meets the same
 * `<link rel="stylesheet" href="./theme.css">` — and if each asks the bundler to name that
 * file, each gets a different name, because a bundler's asset hash is a property of the
 * build and not only of the bytes. The page then ships a URL that names a file nobody wrote.
 *
 * So the name is computed here instead, from the file's own bytes, and every pass that
 * resolves the import gets the same string back. It is the doctrine the framework already
 * applies to its own chunks — pin the name, do not let two builds invent it — carried over
 * to the files a user links.
 *
 * Publishing is separate from naming, and only the host build publishes. A nested pass
 * registers what it saw; the host writes each file exactly once, under the name everyone
 * was told.
 */

import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, relative as relativePath, resolve as resolvePath } from 'node:path';
import {
  AssetLinker,
  compactProjectCss,
  type AssetOrigin,
  type AssetSheet,
  type AssetUrl,
  type Diagnostic,
  type Span,
} from '@fudic/compiler';

/**
 * A file a document links is published as a file. There is no inlining, at no size.
 *
 * The threshold this module was born with was Vite's — under 4096 bytes, a `data:` URI —
 * and it is the right default for an asset imported by a MODULE, where the alternative is a
 * request per icon on a page that already parsed the code naming them. It is the wrong one
 * for a file a DOCUMENT links, and the argument was already written down here for `.css`:
 * a data URI is not revalidated, is not precached, is repeated in full in every page that
 * links it, and dies under a `default-src` that does not name `data:`. Not one of those
 * sentences is about stylesheets. A favicon is the case that made it obvious — three
 * hundred bytes, one per page, in every page of the site, forever.
 *
 * And the weight is not even a wash: base64 is a third bigger than the bytes it carries,
 * and it lands inside a document that cannot be cached the way the file could.
 */
const MIME: Readonly<Record<string, string>> = {
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.json': 'application/json',
  '.txt': 'text/plain',
  '.pdf': 'application/pdf',
};

const extOf = (path: string): string => {
  const dot = path.lastIndexOf('.');
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return dot > slash ? path.slice(dot).toLowerCase() : '';
};

const baseNameOf = (path: string): string => {
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  const name = path.slice(slash + 1);
  const ext = extOf(name);
  return ext === '' ? name : name.slice(0, -ext.length);
};

/** Where a sheet is brought in: the `<link>` or `@import` an author removes, in its file. */
export interface SheetPlace {
  /** Absolute. */
  readonly file: string;
  readonly span: Span;
}

/** A sheet no page kept a rule of: its name, and where it came in when that is a line. */
export interface UnusedSheet {
  readonly name: string;
  readonly site?: SheetPlace;
}

/** Forward slashes, always: these strings end up in ids, in URLs and in comparisons. */
const slashes = (path: string): string => path.replace(/\\/gu, '/');

/** The registry of linked files: their names, their bytes, and where they came from. */
export class LinkedAssets {
  readonly #base: string;
  /** Where the project's public files live, absolute. `''` when the project has none. */
  readonly #publicDir: string;
  /** Absolute source path → the URL the document will carry. */
  readonly #urls = new Map<string, string>();
  /** Published file name → its bytes. What the host build writes. */
  readonly #files = new Map<string, Uint8Array>();
  /** URL path → absolute source path. What the dev server serves. */
  readonly #sources = new Map<string, string>();
  /** The URLs written in a document's `<head>` — the shell (§4.5). */
  readonly #shell = new Set<string>();
  /** Public files named by a relative path instead of by their URL (`FUD0366`). */
  readonly #byPath = new Set<string>();
  /** Where pruned copies are named: `assets` in a build, `@fudic/sheet` in dev (SDD-49 §4.8). */
  readonly #sheetDir: string;
  /**
   * Every sheet a page received — and every file a sheet's `@import`s flattened in — by what
   * names it: its file, or its `fudic.json` entry; and whether ANY page kept a rule of it
   * (SDD-49 §4.11). With the file's own diagnostics, reported once whatever number of pages
   * read it.
   */
  readonly #sheets = new Map<
    string,
    { used: boolean; diagnostics: readonly Diagnostic[]; site: SheetPlace | undefined }
  >();

  /**
   * Whether a page's CSS leaves the page as files (`css: "link"`, SDD-73 §3.5): the `<style>`
   * of a head, an `?inline` sheet and every component's sheets. A policy of what this registry
   * publishes, so every pass that compiles with it answers the same.
   */
  readonly linkCss: boolean;
  /**
   * The base of a `url(…)` written inside CSS. The same as `base` in a build; in dev `base` is
   * `/`, because Vite joins the app's base onto the HTML's attributes, and nothing joins it
   * onto a sheet's `url()` (finding 129).
   */
  readonly #sheetBase: string;

  constructor(base: string, publicDir = '', sheetDir = 'assets', linkCss = false, sheetBase = base) {
    this.#base = base.endsWith('/') ? base : `${base}/`;
    this.#sheetBase = sheetBase.endsWith('/') ? sheetBase : `${sheetBase}/`;
    this.#publicDir = publicDir;
    this.#sheetDir = sheetDir;
    this.linkCss = linkCss;
  }

  /**
   * The URL of a sheet published whole, named `name` (a component's tag, a project sheet's
   * name, a page's file) and holding `css` (SDD-73 §3.5). By the hash of its bytes, like a pruned
   * copy: two pages, or two passes, with the same CSS write one file.
   */
  namedSheet(name: string, css: string): string {
    return this.sheet(`/${name}.css`, css);
  }

  /**
   * The URL of a PRUNED copy of a linked sheet (SDD-49 §4.7): named by the hash of the pruned
   * bytes, so two pages that keep the same rules share one file — and one cache entry — and
   * every pass of the build, compiling the same `.fud`, writes the same name. It does NOT
   * enter the shell (§4.9): it is one page's, and arrives when that page is visited.
   *
   * `css` arrives compacted: it is the emit's `compactProjectCss` output, and compacting it
   * again here would be the second path for CSS this module refuses to have.
   */
  sheet(absPath: string, css: string, origin: AssetOrigin = 'markup'): string {
    const url = this.#publish(slashes(absPath), css);
    if (origin === 'head') this.#shell.add(url);
    return url;
  }

  /** A file the build wrote, named after `path` and the hash of its text. */
  #publish(path: string, text: string): string {
    const bytes = Buffer.from(text, 'utf8');
    const hash = createHash('sha256').update(bytes).digest('base64url').slice(0, 8);
    const fileName = `${this.#sheetDir}/${baseNameOf(path)}-${hash}${extOf(path)}`;
    const url = this.#base + fileName;
    this.#files.set(fileName, bytes);
    this.#sources.set(url, path);
    return url;
  }

  /**
   * The URL of a page's sprite of icons, by the hash of its bytes: two pages that draw the same
   * icons ask for one file. `href` for the `<link>` of a head and `url` for a `<use>`, which in dev
   * nobody joins the app's base onto, as nobody does onto a sheet's `url()`.
   */
  sprite(svg: string): { readonly href: string; readonly url: string } {
    const href = this.#publish('/icons.svg', svg);
    return { href, url: this.#from(href, 'sheet') };
  }

  /**
   * One page's use of one sheet or imported file: `name` is its file or its `fudic.json`
   * entry, `used` whether this page kept a rule of it, `diagnostics` what it says about itself
   * and `site` where it is brought in — both kept from the first page that read it, since
   * they are about the file.
   */
  recordSheet(name: string, used: boolean, diagnostics: readonly Diagnostic[] = [], site?: SheetPlace): void {
    const seen = this.#sheets.get(name);
    if (seen !== undefined) {
      seen.used ||= used;
      return;
    }
    this.#sheets.set(name, { used, diagnostics, site });
  }

  /** The sheets and imported files no page kept a rule of (`FUD0852`), with where each came in. */
  unusedSheets(): readonly UnusedSheet[] {
    return [...this.#sheets].flatMap(([name, s]) =>
      s.used ? [] : [s.site === undefined ? { name } : { name, site: s.site }],
    );
  }

  /** What each file says about itself: `FUD0850`, `FUD0851`, `FUD0853`, `FUD0856`–`FUD0858`. */
  sheetDiagnostics(): ReadonlyMap<string, readonly Diagnostic[]> {
    return new Map([...this.#sheets].map(([name, s]) => [name, s.diagnostics]));
  }

  /**
   * The absolute path of a public file named by a root-absolute specifier, or `undefined`.
   *
   * `/logo.svg` means *the file at the root of what this project serves*, and that is
   * `public/logo.svg`. Answering this is what turns a root-absolute `href` from a string
   * nobody checks into a file the build knows: it exists or it is `FUD0363`, and if a
   * `<head>` links it the Service Worker precaches it without anyone writing `sw.json`.
   */
  /**
   * The root-absolute URL of a path that lands inside `public/`, or `undefined`.
   *
   * Compared on the resolved path, not on the text of the specifier: `../../public/x` and
   * `../styles/../../public/x` are the same file, and only one of them looks like it.
   */
  #underPublic(absPath: string): string | undefined {
    if (this.#publicDir === '') return undefined;
    const rel = relativePath(this.#publicDir, absPath);
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return undefined;
    return `/${slashes(rel)}`;
  }

  publicFile(spec: string): string | undefined {
    if (this.#publicDir === '') return undefined;
    const path = resolvePath(this.#publicDir, `.${AssetLinker.filePath(spec)}`);
    return existsSync(path) ? path : undefined;
  }

  /**
   * The URL of a public file: its own path, under `base`.
   *
   * Nothing is hashed and nothing is published — the file is already at its URL, which is
   * the entire reason it is public. What is added is `base`, because the author wrote
   * `/logo.svg` meaning *the root of my app*, and under `base: '/admin/'` that is
   * `/admin/logo.svg`. Without this the link is a 404 in exactly the deployment that is
   * hardest to test, which is the shape BUG-39 already had once.
   */
  publicUrl(spec: string, origin: AssetOrigin = 'markup'): string {
    const url = this.#base + spec.slice(1);
    if (origin === 'head') this.#shell.add(url);
    return this.#from(url, origin);
  }

  /** `url`, written where `origin` says: a sheet's `url()` under the sheet base. */
  #from(url: string, origin: AssetOrigin): string {
    return origin === 'sheet' ? this.#sheetBase + url.slice(this.#base.length) : url;
  }

  /**
   * The URL of one linked file — computed once, identical from any pass.
   *
   * The hash is over the bytes, so a file that did not change keeps its name across builds
   * and stays in every cache that holds it, and a file that changed gets a new one.
   */
  /**
   * The public files somebody reached by a relative path — `../../public/logo.svg`
   * (`FUD0366`). Reported by the plugin; the URL written is the one the author meant.
   */
  publicByPath(): readonly string[] {
    return [...this.#byPath];
  }

  url(absPath: string, origin: AssetOrigin = 'markup'): string {
    // Inside `public/`: the author asked for both naming schemes at once and would get the
    // worse half of each — a second, hashed copy of a file already served under its own
    // name. Reported (FUD0366) and then written as what they meant, so the page is right
    // even while the build is complaining.
    const inside = this.#underPublic(absPath);
    if (inside !== undefined) {
      this.#byPath.add(inside);
      return this.publicUrl(inside, origin);
    }
    const path = slashes(absPath);
    const cached = this.#urls.get(path);
    if (cached !== undefined) {
      // The same file can be linked from a head in one document and from markup in
      // another. Once it is the shell's, it stays the shell's: the install is the cheaper
      // of the two answers for a file a document needs to render itself.
      if (origin === 'head') this.#shell.add(cached);
      return this.#from(cached, origin);
    }

    const ext = extOf(path);
    // A linked stylesheet goes through the SAME compaction a component's `<style>` does.
    // There is one path for CSS in this framework on purpose: the day there are two, one of
    // the two outputs stops being minified and nobody notices. Everything else is copied
    // byte for byte — it is the file the author wrote.
    const bytes =
      ext === '.css'
        ? Buffer.from(compactProjectCss(readFileSync(path, 'utf8')), 'utf8')
        : readFileSync(path);
    const hash = createHash('sha256').update(bytes).digest('base64url').slice(0, 8);
    const fileName = `assets/${baseNameOf(path)}-${hash}${ext}`;
    const url = this.#base + fileName;
    this.#urls.set(path, url);
    this.#files.set(fileName, bytes);
    this.#sources.set(url, path);
    if (origin === 'head') this.#shell.add(url);
    return this.#from(url, origin);
  }

  /** Whether a document linked the file at `absPath` (a forward-slash path): its bytes are cached here. */
  reads(absPath: string): boolean {
    return this.#urls.has(slashes(absPath));
  }

  /** Every file that has to be published, under the name the documents already carry. */
  files(): ReadonlyMap<string, Uint8Array> {
    return this.#files;
  }

  /**
   * What the Service Worker precaches: every file a document's own `<head>` links.
   *
   * > **Corrección.** This was `stylesheets()`, and the rule was the media type: the sheet
   * > because its absence stops the page painting, an image never, because "an image or a
   * > video is a runtime cache's decision". The second half is true of a photograph inside a
   * > component and false of a favicon, and the browser said so — `install` precached the
   * > stylesheet and not the icon, so the page took THREE loads to work offline: one to
   * > install, a second for the icon to be fetched through the worker and cached, and only
   * > then a third that owed nothing to the network.
   *
   * The line is not stylesheets against images, it is the document against its content. What
   * a `<head>` links is what every page needs to render ITSELF — that is what a shell is.
   * An `<img>` in a component or a `url(…)` in a sheet is content, and that is the one a
   * runtime cache should meet first.
   *
   * Their names change only when their bytes do, so precaching them costs one request the
   * first time and none ever again.
   */
  shell(): readonly string[] {
    return [...this.#shell];
  }

  /**
   * What the dev server answers for a URL: the very bytes the build would publish.
   *
   * Not a re-read of the source, so a stylesheet is compacted in dev exactly as it is in
   * the output — the difference between the two is the kind that is found last.
   */
  served(url: string): { readonly bytes: Uint8Array; readonly type: string } | undefined {
    const source = this.#sources.get(url);
    const bytes = this.#files.get(url.slice(this.#base.length));
    if (source === undefined || bytes === undefined) return undefined;
    return { bytes, type: MIME[extOf(source)] ?? 'application/octet-stream' };
  }
}

/**
 * The resolver the emit is handed for one `.fud`: a specifier as the author wrote it, in,
 * its published URL out.
 *
 * `fudDir` is the directory of the file that wrote the specifier, which is the only thing
 * `./logo.svg` can be relative to.
 */
export function assetUrlFrom(assets: LinkedAssets, fudDir: string): AssetUrl {
  return (spec, origin) =>
    spec.startsWith('/')
      ? assets.publicUrl(spec, origin)
      : assets.url(assetFile(fudDir, spec), origin);
}

/** The same, for the pruned copy of a sheet (SDD-49 §3.6): only relative sheets are pruned. */
export function assetSheetFrom(assets: LinkedAssets, fudDir: string): AssetSheet {
  return (spec, css, origin) =>
    assets.sheet(assetFile(fudDir, AssetLinker.filePath(spec)), css, origin);
}

/**
 * The file a non-root specifier names, `?query` kept: next to the `.fud` that wrote it, or else
 * in a package (finding 3). `@acme/ui/fonts/x.woff2` goes through the package's `exports`, as an
 * `import` would, so a file it does not publish is not reachable either. When neither has it the
 * answer is the relative path, and the missing file is reported as it always was (`FUD0363`).
 */
export function assetFile(fudDir: string, spec: string): string {
  const relative = resolvePath(fudDir, spec);
  const file = AssetLinker.filePath(spec);
  if (existsSync(resolvePath(fudDir, file)) || spec.startsWith('.')) return relative;
  try {
    return createRequire(resolvePath(fudDir, 'index.js')).resolve(file) + spec.slice(file.length);
  } catch {
    return relative;
  }
}
