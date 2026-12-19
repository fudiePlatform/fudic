import { describe, expect, it } from 'vitest';
import {
  CONFIG_FILE,
  readProjectConfig,
  type ConfigIo,
} from '../src/index.js';
import { DEFAULT_LOCALE, PIPES_DIR } from '@fudic/conventions';

const ROOT = '/p';
const PATH = `${ROOT}/${CONFIG_FILE}`;

function io(text: string): ConfigIo {
  return { exists: (path) => path === PATH, read: () => text };
}

/** An `io` whose `read` blows up — a directory, a permission, a racing delete. */
function throwingIo(error: unknown): ConfigIo {
  return {
    exists: () => true,
    read: () => {
      throw error;
    },
  };
}

describe('readProjectConfig', () => {
  it('reads the three fields and says nothing else (criterion 1)', () => {
    const result = readProjectConfig(ROOT, io('{"id":"shop","kind":"app","prefix":"shop"}'));

    expect(result.config).toEqual({ id: 'shop', kind: 'app', prefix: 'shop', globalStyles: [], styles: [], locales: ['en'], server: 'src/server', browser: 'src/browser', pipes: 'src/pipes', earlyHints: true, css: 'inline', diagnostics: { codes: new Map() }, baseline: { target: 'widely', allow: [] } });
    expect(result.diagnostics).toEqual([]);
  });

  it('accepts kind "lib"', () => {
    const result = readProjectConfig(ROOT, io('{"kind":"lib"}'));

    expect(result.config?.kind).toBe('lib');
  });

  it('an absent file is legal and silent — zero diagnostics (criterion 2)', () => {
    const absent: ConfigIo = { exists: () => false, read: () => '' };

    expect(readProjectConfig(ROOT, absent)).toEqual({ config: null, diagnostics: [] });
  });

  it('fills the defaults of the fields that are not there (criterion 4)', () => {
    const result = readProjectConfig(ROOT, io('{}'));

    expect(result.config).toEqual({ id: '', kind: 'app', prefix: '', globalStyles: [], styles: [], locales: ['en'], server: 'src/server', browser: 'src/browser', pipes: 'src/pipes', earlyHints: true, css: 'inline', diagnostics: { codes: new Map() }, baseline: { target: 'widely', allow: [] } });
    expect(result.diagnostics).toEqual([]);
  });

  describe('a broken file degrades and points at the field (criterion 3)', () => {
    it.each([
      ['broken JSON', '{'],
      ['an id that is not a string', '{"id":42}'],
      ['an id with capitals', '{"id":"Shop"}'],
      ['an unknown kind', '{"kind":"plugin"}'],
      ['a prefix carrying the hyphen', '{"prefix":"app-"}'],
    ])('%s leaves no config', (_case, text) => {
      const result = readProjectConfig(ROOT, io(text));

      expect(result.config).toBeNull();
      expect(result.diagnostics).toHaveLength(1);
      expect(result.diagnostics[0]?.code).toBe('FUD0725');
      expect(result.diagnostics[0]?.file).toBe(CONFIG_FILE);
    });

    it('names the guilty field in the message', () => {
      const result = readProjectConfig(ROOT, io('{"prefix":"app-"}'));

      expect(result.diagnostics[0]?.message).toContain('"prefix"');
    });

    it('spans the key, so the editor underlines the field and not the file', () => {
      const text = '{"id":"Shop"}';
      const result = readProjectConfig(ROOT, io(text));

      const span = result.diagnostics[0]?.span;
      expect(span).toEqual({ start: 1, end: 5 });
      expect(text.slice(span!.start, span!.end)).toBe('"id"');
    });

    it('finds the key even when the same text appears first as a value', () => {
      const text = '{"prefix":"id","id":42}';
      const result = readProjectConfig(ROOT, io(text));

      const span = result.diagnostics[0]?.span;
      expect(text.slice(span!.start, span!.end)).toBe('"id"');
      expect(span?.start).toBe(15);
    });

    it('tolerates whitespace between the key and its colon', () => {
      const result = readProjectConfig(ROOT, io('{"id" \t\r\n : 42}'));

      expect(result.diagnostics[0]?.span).toEqual({ start: 1, end: 5 });
    });

    it('carries no span when the key is spelled with escapes', () => {
      const result = readProjectConfig(ROOT, io('{"\\u006bind":"plugin"}'));

      expect(result.diagnostics).toHaveLength(1);
      expect(result.diagnostics[0]?.span).toBeUndefined();
    });

    it('emits one diagnostic per guilty field', () => {
      const result = readProjectConfig(ROOT, io('{"id":"Shop","kind":"plugin","prefix":"A"}'));

      expect(result.diagnostics).toHaveLength(3);
    });

    it('does NOT rescue the good fields of a file with a bad one (§4.2)', () => {
      const result = readProjectConfig(ROOT, io('{"id":"shop","kind":"plugin"}'));

      expect(result.config).toBeNull();
    });

    it.each([
      ['null', 'null'],
      ['a number', '42'],
      ['an array', '[]'],
    ])('%s is not a project configuration', (_case, text) => {
      const result = readProjectConfig(ROOT, io(text));

      expect(result.config).toBeNull();
      expect(result.diagnostics[0]?.message).toContain('must be a JSON object');
    });
  });

  describe('an io that blows up is a diagnostic, never an exception (criterion 6)', () => {
    it('reports the reason of an Error', () => {
      const result = readProjectConfig(ROOT, throwingIo(new Error('EACCES')));

      expect(result.config).toBeNull();
      expect(result.diagnostics[0]?.code).toBe('FUD0725');
      expect(result.diagnostics[0]?.message).toContain('EACCES');
      expect(result.diagnostics[0]?.span).toBeUndefined();
    });

    it('reports something thrown that is not an Error', () => {
      const result = readProjectConfig(ROOT, throwingIo('boom'));

      expect(result.diagnostics[0]?.message).toContain('boom');
    });
  });

  describe('locales (SDD-58 criterion 1, SDD-71 criterion 1)', () => {
    it('an app that declares none is DEFAULT_LOCALE', () => {
      const result = readProjectConfig(ROOT, io('{"id":"shop"}'));

      expect(result.config?.locales).toEqual([DEFAULT_LOCALE]);
      expect(result.config?.locales).toEqual(['en']);
      expect(result.diagnostics).toEqual([]);
    });

    it('a library that declares none reads the default too, and says nothing', () => {
      const result = readProjectConfig(ROOT, io('{"id":"ui","kind":"lib"}'));

      expect(result.config?.locales).toEqual(['en']);
      expect(result.diagnostics).toEqual([]);
    });

    it('reads ["es", "en"] in written order', () => {
      const result = readProjectConfig(ROOT, io('{"id":"shop","locales":["es","en"]}'));

      expect(result.config).toEqual({
        id: 'shop',
        kind: 'app',
        prefix: '',
        globalStyles: [],
        styles: [],
        locales: ['es', 'en'],
        server: 'src/server',
        browser: 'src/browser',
        pipes: 'src/pipes',
        earlyHints: true,
        css: 'inline',
        diagnostics: { codes: new Map() }, baseline: { target: 'widely', allow: [] },
      });
      expect(result.diagnostics).toEqual([]);
    });

    it('canonicalizes every tag', () => {
      const result = readProjectConfig(ROOT, io('{"locales":["EN-us","zh-hant-tw","ES"]}'));

      expect(result.config?.locales).toEqual(['en-US', 'zh-Hant-TW', 'es']);
    });

    it.each([
      ['an empty array', '[]', 'it is empty'],
      ['a repeated tag', '["es","es"]', '"es" is repeated'],
      ['a tag repeated only after canonicalization', '["es","ES"]', '"es" is repeated'],
      ['an invalid tag', '["xx-?"]', '"xx-?" is not a BCP 47 tag'],
      ['a non-string element', '["es",42]', '42 is not a BCP 47 tag'],
      ['a string instead of an array', '"es"', 'it is not an array'],
      ['an object instead of an array', '{"es":true}', 'it is not an array'],
      ['null', 'null', 'it is not an array'],
    ])('%s is FUD0725 problem locales and leaves no config', (_case, value, reason) => {
      const text = `{"id":"shop","locales":${value}}`;
      const result = readProjectConfig(ROOT, io(text));

      expect(result.config).toBeNull();
      expect(result.diagnostics).toHaveLength(1);
      const d = result.diagnostics[0]!;
      expect(d.code).toBe('FUD0725');
      expect(d.severity).toBe('error');
      expect(d.file).toBe(CONFIG_FILE);
      expect(d.message).toContain('"locales" must be a non-empty array of distinct BCP 47 tags');
      expect(d.message).toContain(reason);
      expect(text.slice(d.span!.start, d.span!.end)).toBe('"locales"');
    });

    describe('sourceLocale (finding 158)', () => {
      it('is absent when the file declares none', () => {
        const result = readProjectConfig(ROOT, io('{"locales":["en","es"]}'));

        expect(result.config).not.toHaveProperty('sourceLocale');
      });

      it('is one of locales, canonical', () => {
        const result = readProjectConfig(ROOT, io('{"locales":["en","es"],"sourceLocale":"ES"}'));

        expect(result.config?.sourceLocale).toBe('es');
        expect(result.diagnostics).toEqual([]);
      });

      it.each([
        ['a language that is not one of locales', '"fr"', '"fr"'],
        ['what is not a tag', '42', '"42"'],
      ])('%s is FUD0725 problem source-locale', (_case, value, shown) => {
        const text = `{"locales":["en","es"],"sourceLocale":${value}}`;
        const result = readProjectConfig(ROOT, io(text));

        expect(result.config).toBeNull();
        const d = result.diagnostics[0]!;
        expect(d.code).toBe('FUD0725');
        expect(d.message).toBe(`fudic.json "sourceLocale" must be one of "locales" (en, es); it is ${shown}`);
        expect(text.slice(d.span!.start, d.span!.end)).toBe('"sourceLocale"');
      });
    });

    describe('prefixFirstLocale (finding 170)', () => {
      it('is absent when the file declares none: the first language at the root', () => {
        expect(readProjectConfig(ROOT, io('{"locales":["en","es"]}')).config).not.toHaveProperty('prefixFirstLocale');
      });

      it.each([true, false])('is %s as written', (value) => {
        const result = readProjectConfig(ROOT, io(`{"locales":["en","es"],"prefixFirstLocale":${value}}`));

        expect(result.config?.prefixFirstLocale).toBe(value);
        expect(result.diagnostics).toEqual([]);
      });

      it('what is not a boolean is FUD0725 problem prefix-first-locale', () => {
        const text = '{"locales":["en","es"],"prefixFirstLocale":"yes"}';
        const result = readProjectConfig(ROOT, io(text));

        expect(result.config).toBeNull();
        const d = result.diagnostics[0]!;
        expect(d.code).toBe('FUD0725');
        expect(d.message).toBe('fudic.json "prefixFirstLocale" must be true or false');
        expect(text.slice(d.span!.start, d.span!.end)).toBe('"prefixFirstLocale"');
      });
    });

    describe('i18nMeta (findings 163 and 164)', () => {
      it('is absent when the file declares none', () => {
        expect(readProjectConfig(ROOT, io('{"locales":["en","es"]}')).config).not.toHaveProperty('i18nMeta');
      });

      it('takes its two lists, trimmed and lowercased, and an absent list as empty', () => {
        const result = readProjectConfig(ROOT, io('{"i18nMeta":{"text":[" OG:Title ","twitter:title"]}}'));
        expect(result.diagnostics).toEqual([]);
        expect(result.config?.i18nMeta).toEqual({ text: ['og:title', 'twitter:title'], url: [] });
        expect(readProjectConfig(ROOT, io('{"i18nMeta":{"url":["og:url"]}}')).config?.i18nMeta).toEqual({ text: [], url: ['og:url'] });
      });

      it.each([
        ['not an object', '[]', 'it is not an object'],
        ['null', 'null', 'it is not an object'],
        ['another key', '{"txt":[]}', '"txt" is not "text" or "url"'],
        ['a list that is not one', '{"text":"og:title"}', '"text" is not a list'],
        ['an empty name', '{"url":[" "]}', '"url" holds " ", which is not a name'],
        ['a name that is not text', '{"text":[1]}', '"text" holds 1, which is not a name'],
        ['a name twice, in two lists', '{"text":["og:url"],"url":["OG:URL"]}', '"og:url" is named twice'],
      ])('%s is FUD0725 problem i18n-meta', (_case, value, reason) => {
        const text = `{"i18nMeta":${value}}`;
        const result = readProjectConfig(ROOT, io(text));

        expect(result.config).toBeNull();
        const d = result.diagnostics[0]!;
        expect(d.code).toBe('FUD0725');
        expect(d.message).toBe(
          `fudic.json "i18nMeta" must be { "text"?: ["og:title", …], "url"?: ["og:url", …] }, the name or property of each <meta>, each in one list: ${reason}`,
        );
        expect(text.slice(d.span!.start, d.span!.end)).toBe('"i18nMeta"');
      });
    });

    it('a bad locales does not rescue the other fields, and adds to their diagnostics', () => {
      const result = readProjectConfig(ROOT, io('{"id":"Shop","locales":[]}'));

      expect(result.config).toBeNull();
      expect(result.diagnostics).toHaveLength(2);
    });
  });

  describe('site (SDD-58 criterion 37)', () => {
    it('is absent when the file does not declare it', () => {
      expect(readProjectConfig(ROOT, io('{"id":"shop"}')).config).not.toHaveProperty('site');
    });

    it.each([
      ['https://example.com', 'https://example.com'],
      ['https://Example.COM/', 'https://example.com'],
      ['http://localhost:4173', 'http://localhost:4173'],
      ['https://example.com:443', 'https://example.com'],
    ])('reads %s as the origin %s', (value, origin) => {
      expect(readProjectConfig(ROOT, io(`{"site":"${value}"}`)).config?.site).toBe(origin);
    });

    it.each([
      ['a number', '42', '42 is not a URL'],
      ['a relative path', '"/es"', '"/es" is not a URL'],
      ['another protocol', '"ftp://example.com"', '"ftp:" is not http or https'],
      ['a path', '"https://example.com/app"', 'it has a path'],
      ['a query', '"https://example.com/?a=1"', 'it has a path'],
      ['a fragment', '"https://example.com/#x"', 'it has a path'],
    ])('%s is FUD0725 problem site and leaves no config', (_case, value, reason) => {
      const text = `{"id":"shop","site":${value}}`;
      const result = readProjectConfig(ROOT, io(text));

      expect(result.config).toBeNull();
      const d = result.diagnostics[0]!;
      expect(d.code).toBe('FUD0725');
      expect(d.message).toContain('"site" must be the origin of an http(s) URL');
      expect(d.message).toContain(reason);
      expect(text.slice(d.span!.start, d.span!.end)).toBe('"site"');
    });
  });

  describe('server, browser and api (SDD-60 §3.15, criterion 22)', () => {
    it('the conventions when the file declares none; api only in a library', () => {
      expect(readProjectConfig(ROOT, io('{"id":"shop"}')).config).toMatchObject({ server: 'src/server', browser: 'src/browser', earlyHints: true, css: 'inline' });
      expect(readProjectConfig(ROOT, io('{"id":"shop"}')).config).not.toHaveProperty('api');
      expect(readProjectConfig(ROOT, io('{"id":"ui","kind":"lib"}')).config).toMatchObject({
        server: 'src/server',
        browser: 'src/browser',
        api: 'fudapi',
      });
    });

    it('reads the folders the file names', () => {
      const text = '{"id":"ui","kind":"lib","server":"src/backend","browser":"src/front-halves","api":"contracts"}';
      expect(readProjectConfig(ROOT, io(text)).config).toMatchObject({ server: 'src/backend', browser: 'src/front-halves', api: 'contracts' });
    });

    it('an app ignores api', () => {
      expect(readProjectConfig(ROOT, io('{"api":"/abs"}')).config).not.toHaveProperty('api');
      expect(readProjectConfig(ROOT, io('{"api":"/abs"}')).diagnostics).toEqual([]);
    });

    it.each([
      ['./src/backend', 'src/backend'],
      ['src/backend/', 'src/backend'],
      ['src\\\\backend', 'src/backend'],
      ['src//./backend', 'src/backend'],
      ['backend', 'backend'],
    ])('%s is kept as %s', (value, folder) => {
      expect(readProjectConfig(ROOT, io(`{"server":"${value}"}`)).config?.server).toBe(folder);
    });

    it.each([
      ['a number', 'server', '42', '42 is not a path'],
      ['an empty text', 'browser', '""', '"" is not a path'],
      ['blanks', 'server', '"  "', '"  " is not a path'],
      ['an absolute path', 'server', '"/srv/app"', 'it is absolute'],
      ['a drive', 'browser', '"C:/app"', 'it is absolute'],
      ['a way out', 'server', '"../shared"', 'it leaves the project'],
      ['a way out inside', 'browser', '"src/../../x"', 'it leaves the project'],
      ['nothing left', 'server', '"./"', 'it leaves the project'],
    ])('%s is FUD0725 problem folder and leaves no config', (_case, field, value, reason) => {
      const text = `{"id":"shop","${field}":${value}}`;
      const result = readProjectConfig(ROOT, io(text));

      expect(result.config).toBeNull();
      const d = result.diagnostics[0]!;
      expect(d.code).toBe('FUD0725');
      expect(d.message).toContain(`"${field}" must be a folder inside the project`);
      expect(d.message).toContain(reason);
      expect(text.slice(d.span!.start, d.span!.end)).toBe(`"${field}"`);
    });

    it('pipes is PIPES_DIR when the file declares none, in an app and in a library (SDD-71 §3.1)', () => {
      expect(readProjectConfig(ROOT, io('{"id":"shop"}')).config?.pipes).toBe(PIPES_DIR);
      expect(readProjectConfig(ROOT, io('{"id":"ui","kind":"lib"}')).config?.pipes).toBe('src/pipes');
    });

    it('pipes is read like server and browser', () => {
      expect(readProjectConfig(ROOT, io('{"pipes":"./src/format/"}')).config?.pipes).toBe('src/format');

      const text = '{"id":"shop","pipes":"../shared"}';
      const result = readProjectConfig(ROOT, io(text));
      expect(result.config).toBeNull();
      const d = result.diagnostics[0]!;
      expect(d.code).toBe('FUD0725');
      expect(d.message).toContain('"pipes" must be a folder inside the project');
      expect(d.message).toContain('it leaves the project');
      expect(text.slice(d.span!.start, d.span!.end)).toBe('"pipes"');
    });

    it('a library\'s api is checked like the others', () => {
      const result = readProjectConfig(ROOT, io('{"kind":"lib","api":"../x"}'));
      expect(result.config).toBeNull();
      expect(result.diagnostics[0]!.message).toContain('"api" must be a folder inside the project, like "src/api": it leaves the project');
    });
  });
});

describe('earlyHints and css (SDD-70 §3.10, SDD-73 §3.5)', () => {
  it('read their values, and default to true and "inline"', () => {
    const set = readProjectConfig(ROOT, io('{"earlyHints":false,"css":"link"}'));
    expect(set.config?.earlyHints).toBe(false);
    expect(set.config?.css).toBe('link');
    expect(set.diagnostics).toEqual([]);
    const unset = readProjectConfig(ROOT, io('{}'));
    expect(unset.config?.earlyHints).toBe(true);
    expect(unset.config?.css).toBe('inline');
  });

  it('another type is FUD0725 on the field', () => {
    const text = '{"earlyHints":"yes","css":"file"}';
    const result = readProjectConfig(ROOT, io(text));
    expect(result.config).toBeNull();
    expect(result.diagnostics.map((d) => [d.code, text.slice(d.span!.start, d.span!.end)])).toEqual([
      ['FUD0725', '"earlyHints"'],
      ['FUD0725', '"css"'],
    ]);
  });

  it('`componentStyles` is no longer read: it changes nothing', () => {
    const old = readProjectConfig(ROOT, io('{"componentStyles":"link"}'));
    expect(old.config?.css).toBe('inline');
    expect(old.diagnostics).toEqual([]);
  });
});

describe('guide (SDD-79 §3.1, criterion 1)', () => {
  it('reads the sheet and the icon, as paths of the project', () => {
    const result = readProjectConfig(ROOT, io('{"kind":"lib","guide":{"sheet":"./guide.css","icon":"assets\\\\logo.svg"}}'));
    expect(result.diagnostics).toEqual([]);
    expect(result.config?.guide).toEqual({ sheet: 'guide.css', icon: 'assets/logo.svg' });
  });

  it('the icon is optional, and an app may carry a guide too', () => {
    expect(readProjectConfig(ROOT, io('{"id":"a","guide":{"sheet":"src/guide/guide.css"}}')).config?.guide).toEqual({
      sheet: 'src/guide/guide.css',
    });
  });

  it('is absent when the file does not declare it', () => {
    expect(readProjectConfig(ROOT, io('{"id":"a"}')).config).not.toHaveProperty('guide');
  });

  it('reads pieces alone, as a folder of the project (SDD-89 §3.5)', () => {
    const result = readProjectConfig(ROOT, io('{"id":"a","guide":{"pieces":"./src\\\\guide/"}}'));
    expect(result.diagnostics).toEqual([]);
    expect(result.config?.guide).toEqual({ pieces: 'src/guide' });
  });

  it('reads pieces with an icon', () => {
    const result = readProjectConfig(ROOT, io('{"kind":"lib","guide":{"pieces":"src/guide","icon":"favicon.svg"}}'));
    expect(result.diagnostics).toEqual([]);
    expect(result.config?.guide).toEqual({ pieces: 'src/guide', icon: 'favicon.svg' });
  });

  it.each([
    ['a text', '"x"', 'it is not an object'],
    ['null', 'null', 'it is not an object'],
    ['a list', '["guide.css"]', 'it is not an object'],
    ['neither sheet nor pieces', '{}', '"sheet" or "pieces" is missing'],
    ['only an icon', '{"icon":"x.svg"}', '"sheet" or "pieces" is missing'],
    ['both sheet and pieces', '{"sheet":"g.css","pieces":"src/guide"}', 'it has both "sheet" and "pieces"'],
    ['pieces out of the project', '{"pieces":"../guide"}', '"pieces": it leaves the project'],
    ['absolute pieces', '{"pieces":"/guide"}', '"pieces": it is absolute'],
    ['pieces that is a number', '{"pieces":2}', '"pieces": 2 is not a path'],
    ['pieces with an icon out of the project', '{"pieces":"src/guide","icon":"../x.svg"}', '"icon": it leaves the project'],
    ['a sheet that is a number', '{"sheet":1}', '"sheet": 1 is not a path'],
    ['a sheet out of the project', '{"sheet":"../g.css"}', '"sheet": it leaves the project'],
    ['an absolute sheet', '{"sheet":"/g.css"}', '"sheet": it is absolute'],
    ['an icon that is not text', '{"sheet":"g.css","icon":true}', '"icon": true is not a path'],
    ['an icon out of the project', '{"sheet":"g.css","icon":"../x.svg"}', '"icon": it leaves the project'],
  ])('%s is FUD0725 problem guide over the field, and leaves no config', (_case, value, reason) => {
    const text = `{"id":"shop","guide":${value}}`;
    const result = readProjectConfig(ROOT, io(text));
    expect(result.config).toBeNull();
    const d = result.diagnostics[0]!;
    expect(d.code).toBe('FUD0725');
    expect(d.message).toContain(
      '"guide" must be { "sheet": "guide.css" } (a whole guide) or { "pieces": "src/guide" } ' +
        '(files that replace the guide\'s), with an optional "icon" and paths inside the project',
    );
    expect(d.message).toContain(reason);
    expect(text.slice(d.span!.start, d.span!.end)).toBe('"guide"');
  });
});

describe('deploy (SDD-92 §3.5, criterion 11)', () => {
  it('target, group and the target’s own object, as written', () => {
    const result = readProjectConfig(ROOT, io('{"id":"shop","deploy":{"target":"cloudflare","group":"tienda","cloudflare":{"limits":{"body":"200mb"}}}}'));
    expect(result.diagnostics).toEqual([]);
    expect(result.config?.deploy).toEqual({ target: 'cloudflare', group: 'tienda', options: { limits: { body: '200mb' } } });
  });

  it('without group, the id; without the target’s object, {}', () => {
    expect(readProjectConfig(ROOT, io('{"id":"shop","deploy":{"target":"static"}}')).config?.deploy).toEqual({ target: 'static', group: 'shop', options: {} });
  });

  it('a connector of another package is named by its package, its options under that name', () => {
    const text = '{"id":"shop","deploy":{"target":"@acme/fudic-netlify","@acme/fudic-netlify":{"region":"eu"}}}';
    expect(readProjectConfig(ROOT, io(text)).config?.deploy).toEqual({ target: '@acme/fudic-netlify', group: 'shop', options: { region: 'eu' } });
    expect(readProjectConfig(ROOT, io('{"id":"shop","deploy":{"target":"fudic-netlify"}}')).config?.deploy?.target).toBe('fudic-netlify');
  });

  it('a file without deploy has none', () => {
    expect(readProjectConfig(ROOT, io('{"id":"shop"}')).config).not.toHaveProperty('deploy');
  });

  it.each([
    ['not an object', '"cloudflare"', 'it is not an object'],
    ['an array', '[]', 'it is not an object'],
    ['null', 'null', 'it is not an object'],
    ['no target', '{"group":"g"}', '"target" must name a connector, like "cloudflare", "static" or the package of a connector; it is undefined'],
    ['a target that is no package name', '{"target":"Cloud Flare"}', 'it is "Cloud Flare"'],
    ['a target that is not a string', '{"target":3}', 'it is 3'],
    ['a group with capitals', '{"target":"cloudflare","group":"Tienda"}', '"group" must be lowercase and may contain hyphens, like an "id"; it is "Tienda"'],
    ['a group that is not a string', '{"target":"cloudflare","group":1}', 'it is 1'],
    ['an unknown key', '{"target":"cloudflare","vercel":{}}', '"vercel" is not "target", "group" or "cloudflare"'],
    ['the target’s key not an object', '{"target":"cloudflare","cloudflare":true}', '"cloudflare" is not an object'],
  ])('%s is FUD0725 problem deploy over the field', (_case, value, reason) => {
    const text = `{"id":"shop","deploy":${value}}`;
    const result = readProjectConfig(ROOT, io(text));
    const d = result.diagnostics[0]!;
    expect(d.code).toBe('FUD0725');
    expect(d.message).toContain('fudic.json "deploy" must be { "target": "<target>", "group"?: "name", "<target>"?: { … } }');
    expect(d.message).toContain(reason);
    expect(text.slice(d.span!.start, d.span!.end)).toBe('"deploy"');
  });

  it('no group and no id to take it from', () => {
    const d = readProjectConfig(ROOT, io('{"deploy":{"target":"cloudflare"}}')).diagnostics[0]!;
    expect(d.code).toBe('FUD0725');
    expect(d.message).toContain('"group" is missing, and the file has no "id" to take it from');
  });
});
