/**
 * The asset linker (SDD-19 §4.5). Under `linkAssets`, static relative asset URLs on
 * elements (`src`/`poster`/`<link href>`) and inside CSS `url(…)` become ES imports
 * Vite resolves and hashes; absolute/scheme/data/`<a href>`/dynamic refs are left as
 * literals. Off by default the emit is byte-identical (proven by the golden tests).
 */
import { describe, expect, it } from 'vitest';
import { resolveComponents, emitComponentModule, AssetLinker } from '../../src/emit/index.js';
import { memoryIo } from './_support.js';

describe('AssetLinker.linkable', () => {
  it('asks the host about the two ways of naming a file of your own', () => {
    // Relative: the framework chooses the URL — hashed, published.
    expect(AssetLinker.linkable('./logo.png')).toBe(true);
    expect(AssetLinker.linkable('../a/b.svg')).toBe(true);
    expect(AssetLinker.linkable('logo.png')).toBe(true);
    // Root-absolute: the AUTHOR chose the URL, and the file is the project's public one.
    // It used to be waved through as "already final", and that is why a typo there was a
    // 404 nobody reported and the Service Worker never heard of the file. Asking about it
    // changes nothing it produces — the URL comes back as written, plus `base`.
    expect(AssetLinker.linkable('/logo.svg')).toBe(true);
    // Including a `.js`, which is code and never published, but IS served as it is: that
    // is what being public means.
    expect(AssetLinker.linkable('/probe.js')).toBe(true);
  });

  it('rejects what is already a final URL, and none of it ours', () => {
    expect(AssetLinker.linkable('https://cdn/x.png')).toBe(false);
    expect(AssetLinker.linkable('data:image/png;base64,AAAA')).toBe(false);
    expect(AssetLinker.linkable('//cdn/x.png')).toBe(false);
    expect(AssetLinker.linkable('#frag')).toBe(false);
    expect(AssetLinker.linkable('')).toBe(false);
  });

  it('never links CODE: a module is compiled, an asset is fetched as it is', () => {
    // Publishing one as an asset copies the SOURCE into the output and hands the page a URL
    // to it, which is how a misplaced `<link rel="component">` shipped a component's source
    // inside every document.
    expect(AssetLinker.linkable('./s-hero.fud')).toBe(false);
    expect(AssetLinker.linkable('./analytics.js')).toBe(false);
    expect(AssetLinker.linkable('../lib/index.mjs')).toBe(false);
    expect(AssetLinker.linkable('./app.ts')).toBe(false);
    expect(AssetLinker.linkable('./view.tsx')).toBe(false);
    // The query is an instruction to the bundler, not part of the name.
    expect(AssetLinker.linkable('./s-hero.fud?raw')).toBe(false);
    // And the extension is read from the FILE, never from a directory that happens to
    // carry a dot: `./v1.2/logo.png` is an image, and `./assets.js/logo` is not a `.js`.
    expect(AssetLinker.linkable('./v1.2/logo.png')).toBe(true);
    expect(AssetLinker.linkable('./assets.js/logo')).toBe(true);
    expect(AssetLinker.linkable('./theme.css')).toBe(true);
    expect(AssetLinker.linkable('./logo.SVG')).toBe(true);
    expect(AssetLinker.linkable('./bundle.JS')).toBe(false);
  });
});

const componentSrc = (linkAssets: boolean): string => {
  const io = memoryIo({
    '/home.fud':
      '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./m.fud">\n',
    '/m.fud':
      '<m-el>\n  <template shadowrootmode="open">' +
      '<img src="./logo.png">' +
      '<img src="https://cdn/x.png">' +
      '<link rel="stylesheet" href="./s.css">' +
      '<a href="./other.html">x</a>' +
      '</template>\n</m-el>\n' +
      '<head><style>.x{ background: url(./bg.png) } .y{ list-style: url("http://y/z.png") }</style>',
  });
  const g = resolveComponents('/home.fud', io);
  return emitComponentModule(g, g.components.get('m-el')!, { linkAssets });
};

describe('emitComponentModule — linkAssets on', () => {
  const src = componentSrc(true);

  it('rewrites a static relative src to an imported binding', () => {
    expect(src).toContain('import __fudic_asset_0 from "./logo.png";');
    expect(src).toContain('<img src=\\"", "');
    expect(src).toContain('$w.attr(__fudic_asset_0);');
  });

  it('leaves an absolute src as a literal string', () => {
    expect(src).toContain('<img src=\\"https://cdn/x.png\\">');
  });

  it('links a <link href> but never an <a href>', () => {
    expect(src).toContain('import __fudic_asset_1 from "./s.css";');
    expect(src).toContain('$w.attr(__fudic_asset_1);');
    expect(src).toContain('<a href=\\"./other.html\\">'); // <a href> stays a literal, not imported
  });

  it('rewrites a relative CSS url(…) to an interpolated import, leaving absolute ones', () => {
    expect(src).toContain('import __fudic_asset_2 from "./bg.png";');
    expect(src).toContain('url(${__fudic_asset_2})');
    expect(src).toContain('url("http://y/z.png")'); // absolute CSS url untouched
  });
});

describe('emitComponentModule — linkAssets off (default)', () => {
  const src = componentSrc(false);

  it('keeps every asset URL as an inline literal (no imports)', () => {
    expect(src).not.toContain('__fudic_asset_');
    expect(src).toContain('<img src=\\"./logo.png\\">');
    expect(src).toContain('url(./bg.png)');
  });
});

/**
 * BUG-40 §3.1: with a resolver, the emit writes the published URL and registers NO import.
 *
 * An import asks the bundler what a file MEANS, and the answer depends on the extension —
 * a `.css` is a stylesheet with no default export, and the build dies — and on which of the
 * three passes is asking, because a bundler's asset hash is a property of the bundle. The
 * host knows the one answer, so it is asked for it.
 */
describe('emitComponentModule — the host names the asset', () => {
  const asked: string[] = [];
  const src = (() => {
    const io = memoryIo({
      '/home.fud':
        '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./m.fud">\n',
      '/m.fud':
        '<m-el>\n  <template shadowrootmode="open">' +
        '<img src="./logo.png">' +
        '<img src="https://cdn/x.png">' +
        '<link rel="stylesheet" href="./theme.css">' +
        '</template>\n</m-el>\n' +
        '<head><style>.x{ background: url(./bg.png) }</style>',
    });
    const g = resolveComponents('/home.fud', io);
    return emitComponentModule(g, g.components.get('m-el')!, {
      linkAssets: true,
      assetUrl: (spec) => {
        asked.push(spec);
        return `/assets/${spec.replace(/^\.\//u, '').replace('.', '-Hs8')}`;
      },
    });
  })();

  it('writes the URL as a literal and imports nothing at all', () => {
    expect(src).not.toContain('__fudic_asset_');
    // Only the writer: no asset is imported.
    expect(src.match(/^import .*$/gmu)).toEqual(["import { statics } from '@fudic/ssr';"]);
    expect(src).toContain('$w.attr("/assets/logo-Hs8png");');
  });

  it('names a stylesheet too — the import that used to kill the build', () => {
    expect(src).toContain('"/assets/theme-Hs8css"');
  });

  it('reaches inside the CSS as well, so one file cannot get two names', () => {
    expect(src).toContain('url(${"/assets/bg-Hs8png"})');
  });

  it('is never asked about a URL that is already final', () => {
    expect(asked).not.toContain('https://cdn/x.png');
  });
});

describe('AssetLinker.filePath', () => {
  it('is the file a specifier names, without the instruction to the bundler', () => {
    // `theme.css?url` is a real file asked for in a particular way. Answering "not found"
    // to it reports a missing asset that is sitting right there.
    expect(AssetLinker.filePath('./theme.css?url')).toBe('./theme.css');
    expect(AssetLinker.filePath('./logo.png')).toBe('./logo.png');
  });

  it('is what the existence check is asked about, and what FUD0363 names', () => {
    const linker = new AssetLinker(true, (file) => file === './there.css');
    expect(linker.maybeRef('./there.css?url')).toBe('__fudic_asset_0');
    expect(linker.maybeRef('./gone.css?url')).toBeNull();
    expect(linker.missing()).toEqual(['./gone.css']);
  });

  it('registers one import per specifier, however many times it is referenced', () => {
    const linker = new AssetLinker(true);
    expect(linker.maybeRef('./logo.png')).toBe('__fudic_asset_0');
    expect(linker.maybeRef('./logo.png')).toBe('__fudic_asset_0');
    expect(linker.imports()).toEqual(['import __fudic_asset_0 from "./logo.png";']);
  });
});

/**
 * SDD-45 §3.6 — the reader behind `?inline`.
 *
 * Only ever asked about a specifier the author asked to EMBED, and what comes back goes into
 * the document, so every «no» here has to leave the reference exactly as it was written
 * rather than put an empty `<style>` in the page.
 */
describe('AssetLinker.textOf', () => {
  it('reads the file a linkable specifier names', () => {
    const linker = new AssetLinker(true, undefined, undefined, (file) =>
      file === './tokens.css' ? ':root{}' : null,
    );
    // The query is the instruction to the bundler and not part of the name, so the reader is
    // asked about the FILE — the same cut `filePath` makes everywhere else.
    expect(linker.textOf('./tokens.css?inline')).toBe(':root{}');
    expect(linker.textOf('./gone.css?inline')).toBeNull();
  });

  it('answers null when nobody can read here: linking off, or no reader at all', () => {
    // Two of the three «no»s, and they are the ordinary ones: a golden render and
    // `renderToString` have no filesystem, and a project with `linkAssets` off has no
    // business rewriting anything.
    const off = new AssetLinker(false, undefined, undefined, () => ':root{}');
    expect(off.textOf('./tokens.css?inline')).toBeNull();
    const noReader = new AssetLinker(true);
    expect(noReader.textOf('./tokens.css?inline')).toBeNull();
  });

  it('answers null for what is already a final URL, and never asks the reader', () => {
    let asked = 0;
    const linker = new AssetLinker(true, undefined, undefined, () => {
      asked += 1;
      return ':root{}';
    });
    // A sheet on a CDN is not ours to embed, and neither is a data URI — it is already in
    // the document by another road.
    expect(linker.textOf('https://cdn.test/x.css?inline')).toBeNull();
    expect(linker.textOf('data:text/css,:root{}')).toBeNull();
    expect(asked).toBe(0);
  });
});

/**
 * SDD-95 §3.4 — a sheet's text, shared by content. When the host names modules by their
 * content, the sheet is the import of the module that holds it, so two pages with the same
 * sheet import one module; without such a host, it is the template, as it always was.
 */
describe('AssetLinker.sheetText — a sheet by content (SDD-95 §3.4)', () => {
  /** A host that names each module by its code, and remembers what it was handed. */
  function host(): { modules: string[]; name: (code: string) => string } {
    const modules: string[] = [];
    return {
      modules,
      name: (code) => {
        if (!modules.includes(code)) modules.push(code);
        return `fudic:sheet/${modules.indexOf(code)}`;
      },
    };
  }

  it('is the template when the host names no modules', () => {
    const linker = new AssetLinker(true);
    expect(linker.sheetText('a{color:red}')).toBe('`a{color:red}`');
    expect(linker.imports()).toEqual([]);
  });

  it('is the import of the module holding the template, which the host names', () => {
    const h = host();
    const linker = new AssetLinker(true, undefined, undefined, undefined, undefined, h.name);
    expect(linker.sheetText('a{content:"`"}')).toBe('$sheet0');
    expect(h.modules).toEqual(['export default `a{content:"\\`"}`;\n']);
    expect(linker.imports()).toEqual(['import $sheet0 from "fudic:sheet/0";']);
  });

  it('one binding per module, however many times its sheet is asked for', () => {
    const h = host();
    const linker = new AssetLinker(false, undefined, undefined, undefined, undefined, h.name);
    expect(linker.sheetText('a{}')).toBe('$sheet0');
    expect(linker.sheetText('b{}')).toBe('$sheet1');
    expect(linker.sheetText('a{}')).toBe('$sheet0');
    expect(linker.imports()).toEqual(['import $sheet0 from "fudic:sheet/0";', 'import $sheet1 from "fudic:sheet/1";']);
  });

  it('a sheet that reads an asset this module imports stays here, as its template', () => {
    // The binding of the asset means nothing in another module.
    const h = host();
    const linker = new AssetLinker(true, () => true, undefined, undefined, undefined, h.name);
    expect(linker.sheetText('a{background:url(./bg.png)}')).toBe('`a{background:url(${__fudic_asset_0})}`');
    expect(h.modules).toEqual([]);
    expect(linker.imports()).toEqual(['import __fudic_asset_0 from "./bg.png";']);
    // Asked again, the asset is already imported and no new import is added: still the
    // template, as the first time, because the sheet still reads it.
    expect(linker.sheetText('a{background:url(./bg.png)}')).toBe('`a{background:url(${__fudic_asset_0})}`');
    expect(h.modules).toEqual([]);
    // A sheet that reads no asset goes to its module, beside it.
    expect(linker.sheetText('b{}')).toBe('$sheet0');
  });

  it('a sheet whose asset the host answered with a URL goes to its module: a literal reads nothing here', () => {
    const h = host();
    const linker = new AssetLinker(true, () => true, (spec) => `/assets/${spec.slice(2)}`, undefined, undefined, h.name);
    expect(linker.sheetText('a{background:url(./bg.png)}')).toBe('$sheet0');
    expect(h.modules).toEqual(['export default `a{background:url(${"/assets/bg.png"})}`;\n']);
  });
});

describe('AssetLinker.cssLinked — a pruned copy published as a file (SDD-49 §4.7)', () => {
  const url = (spec: string): string => `/assets/${spec.replace(/^\.\//u, '')}`;

  it('writes each linkable url() as the URL the host gave it', () => {
    const linker = new AssetLinker(true, undefined, url);
    expect(linker.cssLinked('a{background:url("./bg.png")}')).toBe('a{background:url("/assets/bg.png")}');
  });

  it('leaves a final URL, and everything without a host that names URLs, as written', () => {
    const linker = new AssetLinker(true, undefined, url);
    const css = 'a{background:url(https://cdn.test/x.png)}';
    expect(linker.cssLinked(css)).toBe(css);
    expect(new AssetLinker(true).cssLinked('a{background:url(./bg.png)}')).toBe(
      'a{background:url(./bg.png)}',
    );
    expect(new AssetLinker(false, undefined, url).cssLinked('a{background:url(./bg.png)}')).toBe(
      'a{background:url(./bg.png)}',
    );
  });
  it('tells the host a url() inside CSS is a sheet, both as a file and as a module (finding 129)', () => {
    const origins: string[] = [];
    const linker = new AssetLinker(true, undefined, (spec, origin) => {
      origins.push(origin);
      return url(spec);
    });
    linker.cssLinked('a{background:url(./bg.png)}');
    expect(linker.cssTemplate('a{background:url(./bg.png)}')).toBe('`a{background:url(${"/assets/bg.png"})}`');
    expect(origins).toEqual(['sheet', 'sheet']);
  });
});
