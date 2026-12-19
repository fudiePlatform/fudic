import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/** What is wrong with `fudic.json`: one per guilty field, each with its own wording. */
export type FUD0725Problem =
  /** The file exists and could not be read. */
  | { readonly problem: 'unreadable'; readonly reason: string }
  /** The text does not parse as JSON. */
  | { readonly problem: 'not-json'; readonly reason: string }
  /** The JSON is not an object. */
  | { readonly problem: 'not-object' }
  /** A string field (`id`, `prefix`) of the wrong type or shape. */
  | {
      readonly problem: 'string-field';
      readonly field: string;
      /** The source of the pattern it has to match. */
      readonly pattern: string;
      /** What the pattern means, in words. */
      readonly note: string;
    }
  /** `kind` is neither `app` nor `lib`. */
  | { readonly problem: 'kind' }
  /** `globalStyles`/`styles` written as an array: the shape `styles` used to have. */
  | { readonly problem: 'style-array'; readonly field: string }
  /** `globalStyles`/`styles` that is not an object. */
  | { readonly problem: 'style-not-object'; readonly field: string }
  /** One entry of `globalStyles`/`styles` with a bad name or a non-string path. */
  | {
      readonly problem: 'style-entry';
      readonly field: string;
      readonly name: string;
      /** The source of the pattern a sheet name has to match. */
      readonly pattern: string;
    }
  /** A CLI flag whose value would be written into `fudic.json` and fail its own reader. */
  | {
      readonly problem: 'flag';
      readonly field: string;
      readonly value: string;
      /** The source of the pattern the value has to match. */
      readonly pattern: string;
    }
  /** `locales` that is not a non-empty array of distinct BCP 47 tags (SDD-58). */
  | {
      readonly problem: 'locales';
      /** What is wrong with it: not an array, empty, a repeated tag or an invalid one. */
      readonly reason: string;
    }
  /** `sourceLocale` that is not one of `locales`. */
  | {
      readonly problem: 'source-locale';
      readonly value: string;
      readonly locales: readonly string[];
    }
  /** `i18nMeta` that is not `{ text?, url? }` of distinct `<meta>` names. */
  | {
      readonly problem: 'i18n-meta';
      /** What is wrong with it: not an object, another key, not a list of names, a repeated name. */
      readonly reason: string;
    }
  /** `site` that is not the origin of an http(s) URL (SDD-58). */
  | {
      readonly problem: 'site';
      /** What is wrong with it: not a string, not a URL, another protocol, or a path. */
      readonly reason: string;
    }
  /** `server`, `browser` or `api` that is not a folder inside the project (SDD-60 §3.15). */
  | {
      readonly problem: 'folder';
      readonly field: string;
      /** What is wrong with it: not a string, absolute, or outside the project. */
      readonly reason: string;
    }
  /** `earlyHints` that is not a boolean (SDD-70 §3.10). */
  | { readonly problem: 'early-hints' }
  /** `prefixFirstLocale` that is not a boolean. */
  | { readonly problem: 'prefix-first-locale' }
  /** `css` that is neither `"inline"` nor `"link"` (SDD-73 §3.5). */
  | { readonly problem: 'css' }
  /** `guide` that is not `{ sheet }` or `{ pieces }`, with `icon?` and paths inside the project (SDD-89 §3.5). */
  | {
      readonly problem: 'guide';
      /** What is wrong with it: not an object, no sheet, or a path that is not one or leaves. */
      readonly reason: string;
    }
  /** `diagnostics` that is not an object of code (or `warnings`) to level (SDD-83 §3.1). */
  | {
      readonly problem: 'diagnostics';
      /** What is wrong with it: not an object, a key that is not a code, a level not in the list. */
      readonly reason: string;
    }
  /** `baseline` that is not a level or `{ target, allow? }` (SDD-83 §3.4). */
  | {
      readonly problem: 'baseline';
      /** What is wrong with it: not a level, a year out of range, an `allow` that is not ids. */
      readonly reason: string;
    }
  /**
   * `deploy` that is not `{ target, group?, <target>? }`, or a `deploy.<target>` its connector's
   * schema refuses (SDD-92 §3.5).
   */
  | {
      readonly problem: 'deploy';
      /** What is wrong with it, naming the field. */
      readonly reason: string;
    };

/** Parameters of `FUD0725`. */
export type FUD0725Params = FileInput & FUD0725Problem;

function describe(p: FUD0725Problem): string {
  switch (p.problem) {
    case 'unreadable':
      return `fudic.json could not be read: ${p.reason}`;
    case 'not-json':
      return `fudic.json is not valid JSON: ${p.reason}`;
    case 'not-object':
      return 'fudic.json must be a JSON object';
    case 'string-field':
      return `fudic.json "${p.field}" must be a string matching ${p.pattern} (${p.note})`;
    case 'kind':
      return 'fudic.json "kind" must be "app" or "lib"';
    case 'style-array':
      return (
        `fudic.json "${p.field}" must be an object of "name": "path" — a sheet for every component goes in ` +
        '"globalStyles", one a component chooses goes in "styles"'
      );
    case 'style-not-object':
      return `fudic.json "${p.field}" must be an object of "name": "path"`;
    case 'style-entry':
      return (
        `fudic.json "${p.field}.${p.name}" must be a path, under a name matching ${p.pattern} ` +
        '(no hyphen: the hyphen is what makes a tag)'
      );
    case 'flag':
      return `--${p.field} "${p.value}" is not usable in fudic.json: it must match ${p.pattern}`;
    case 'locales':
      return `fudic.json "locales" must be a non-empty array of distinct BCP 47 tags: ${p.reason}`;
    case 'source-locale':
      return `fudic.json "sourceLocale" must be one of "locales" (${p.locales.join(', ')}); it is ${JSON.stringify(p.value)}`;
    case 'i18n-meta':
      return (
        'fudic.json "i18nMeta" must be { "text"?: ["og:title", …], "url"?: ["og:url", …] }, ' +
        `the name or property of each <meta>, each in one list: ${p.reason}`
      );
    case 'site':
      return `fudic.json "site" must be the origin of an http(s) URL, like "https://example.com": ${p.reason}`;
    case 'folder':
      return `fudic.json "${p.field}" must be a folder inside the project, like "src/${p.field}": ${p.reason}`;
    case 'early-hints':
      return 'fudic.json "earlyHints" must be true or false';
    case 'prefix-first-locale':
      return 'fudic.json "prefixFirstLocale" must be true or false';
    case 'css':
      return 'fudic.json "css" must be "inline" (the CSS inside the page) or "link" (a file per sheet)';
    case 'guide':
      return (
        'fudic.json "guide" must be { "sheet": "guide.css" } (a whole guide) or { "pieces": "src/guide" } ' +
        `(files that replace the guide's), with an optional "icon" and paths inside the project: ${p.reason}`
      );
    case 'diagnostics':
      return `fudic.json "diagnostics" must be an object of "FUDnnnn" or "warnings" to "off", "hint", "info", "warning" or "error": ${p.reason}`;
    case 'baseline':
      return `fudic.json "baseline" must be "widely", "newly", a year, or { "target": …, "allow"?: ["feature-id"] }: ${p.reason}`;
    case 'deploy':
      return `fudic.json "deploy" must be { "target": "<target>", "group"?: "name", "<target>"?: { … } }: ${p.reason}`;
  }
}

/** `fudic.json` is unreadable or has an invalid shape; was `FUD0720` (SDD-41). */
export const FUD0725 = (p: FUD0725Params): FileDiagnostic => file('FUD0725', 'error', describe(p), p);
