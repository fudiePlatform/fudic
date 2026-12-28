/**
 * One icon of the guide, from its `.svg` to what a page draws it with: the value of its custom
 * property, and the `<symbol>` of a sprite.
 *
 * A small reader and not an XML parser: it asks the three things an icon cannot do without —
 * that the file is one `<svg>`, that it has a `viewBox`, that its name can be a custom
 * property's — and takes out what a browser does not draw. What it cannot know is whether the
 * drawing is any good, and `/_guide` shows that.
 */

/** Why a file of `icons/` is no icon. */
export type IconProblem = 'name' | 'svg' | 'viewBox';

/**
 * Where the colours of a drawing come from: the text beside it (`currentColor`, or no colour at
 * all), the drawing itself, or some from each.
 */
export type IconColours = 'text' | 'own' | 'both';

/** One icon, read. */
export interface IconDrawing {
  /** The value of its custom property: `url("data:image/svg+xml,…")`. */
  readonly value: string;
  /** Its `<symbol id="<name>">`, that shares a file with the others without touching them. */
  readonly symbol: string;
  readonly colours: IconColours;
}

/** `close`, `arrow-up`, `h1`: what can follow `--guide-icon-` and be typed without quoting. */
const ICON_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** What precedes the root and draws nothing: a byte order mark, the declaration, a doctype. */
const PROLOG = /^\uFEFF?\s*(?:<\?[\s\S]*?\?>\s*)*(?:<!DOCTYPE[^>[]*(?:\[[\s\S]*?\]\s*)?>\s*)?/iu;

/** The root's opening tag, its attributes in quotes, where a `>` may be. */
const ROOT = /^<svg(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/u;

/** The icon `name` drawn by `svg`, or why it is none. Never throws. */
export function readIcon(name: string, svg: string): IconDrawing | { readonly problem: IconProblem } {
  if (!ICON_NAME.test(name)) return { problem: 'name' };
  const drawing = svg
    .replace(/<!--[\s\S]*?-->/gu, '')
    .replace(PROLOG, '')
    .replace(/<metadata\b[^>]*(?:\/>|>[\s\S]*?<\/metadata\s*>)/gu, '')
    .replace(/>\s*[\r\n]\s*</gu, '><')
    .trim();
  const root = ROOT.exec(drawing);
  if (root === null || !(root[1]!.endsWith('/') || /<\/svg\s*>$/u.test(drawing))) return { problem: 'svg' };
  if (!/\sviewBox\s*=/u.test(root[1]!)) return { problem: 'viewBox' };
  // An image is a document of its own: without its namespace a browser draws nothing.
  const namespaced = /\sxmlns\s*=/u.test(root[1]!) ? drawing : drawing.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return {
    value: `url("data:image/svg+xml,${encode(namespaced)}")`,
    symbol: symbolOf(name, drawing, root[0], root[1]!),
    colours: coloursOf(drawing),
  };
}

/** What the root says of itself as a file or as a box, and a `<symbol>` does not. */
const FILE_ATTRIBUTES = /\s(?:xmlns|id|version|width|height|x|y)\s*=\s*(?:"[^"]*"|'[^']*')/gu;

/** The `<symbol>`: the root's other attributes stay, because what is inside inherits them. */
function symbolOf(name: string, drawing: string, opening: string, attributes: string): string {
  const inside = opening.endsWith('/>') ? '' : drawing.slice(opening.length).replace(/<\/svg\s*>$/u, '');
  const kept = attributes.replace(/\/$/u, '').replace(FILE_ATTRIBUTES, '').trimEnd();
  return apart(name, `<symbol id="${name}"${kept}>`, inside);
}

/**
 * The drawing with its ids and its classes under the icon's name: in a sprite they share one
 * document with the ones of every other icon, and drawing programs name them all alike (`a`,
 * `cls-1`).
 */
function apart(name: string, opening: string, inside: string): string {
  const ids = new Set([...inside.matchAll(/\sid\s*=\s*["']([^"']+)["']/gu)].map((m) => m[1]!));
  const own = (id: string): string => (ids.has(id) ? `${name}-${id}` : id);
  const classes = (text: string): string =>
    text.replace(/(\sclass\s*=\s*)(["'])([^"']*)\2/gu, (_, start: string, quote: string, list: string) => {
      const renamed = list.split(/\s+/u).filter((c) => c !== '').map((c) => `${name}-${c}`);
      return `${start}${quote}${renamed.join(' ')}${quote}`;
    });
  const drawn = classes(inside)
    .replace(/(\sid\s*=\s*["'])([^"']+)/gu, (_, start: string, id: string) => start + own(id))
    .replace(/(\shref\s*=\s*["']#|\sxlink:href\s*=\s*["']#|url\(\s*["']?#)([^"')\s]+)/gu, (_, start: string, id: string) => start + own(id))
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gu, (_, start: string, css: string, end: string) => {
      // Only what stands before a `{` is a selector: `.5px` and `#fff` are values.
      const scoped = css.replace(/[^{}]+(?=\{)/gu, (selector) =>
        selector
          .replace(/\.([A-Za-z_][\w-]*)/gu, (_c, cls: string) => `.${name}-${cls}`)
          .replace(/#([A-Za-z_][\w-]*)/gu, (_i, id: string) => `#${own(id)}`),
      );
      return start + scoped + end;
    });
  return `${classes(opening)}${drawn}</symbol>`;
}

/** A tag with its attributes, quoted as in the root. */
const TAG = /<(\/?)([\w:-]+)((?:[^>"']|"[^"]*"|'[^']*')*)>/gu;

/** What takes a colour, as an attribute or as a declaration. */
const COLOUR = /(?:^|[\s;{"'])(fill|stroke|stop-color|flood-color|lighting-color|color)\s*(?:=\s*["']\s*|:\s*)([^"';}]+)/giu;

/** What is painted with the colour of `fill`, black when nobody says one: a line has no inside. */
const FILLED: ReadonlySet<string> = new Set(['path', 'rect', 'circle', 'ellipse', 'polyline', 'polygon', 'text']);

/** What gives a shape and never a colour. */
const SHAPES_ONLY: ReadonlySet<string> = new Set(['clipPath', 'mask']);

/** Read tag by tag: a shape nobody gives a `fill` to takes the one of the text, as `currentColor` does. */
function coloursOf(drawing: string): IconColours {
  let text = false;
  let own = false;
  const colours = (css: string): boolean => {
    let fills = false;
    for (const [, property, value] of css.matchAll(COLOUR)) {
      if (property!.toLowerCase() === 'fill') fills = true;
      const colour = value!.trim().toLowerCase();
      if (colour === 'currentcolor') text = true;
      else if (!/^(?:none|transparent|inherit|context-|url\()/u.test(colour)) own = true;
    }
    return fills;
  };
  const sheets = [...drawing.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gu)].map((m) => m[1]!);
  const filledByCss = sheets.map(colours).includes(true);
  const open: { readonly fills: boolean; readonly shape: boolean }[] = [{ fills: filledByCss, shape: false }];
  for (const [, closing, tag, attributes] of drawing.matchAll(TAG)) {
    if (closing === '/') {
      if (open.length > 1) open.pop();
      continue;
    }
    const outer = open.at(-1)!;
    const shape = outer.shape || SHAPES_ONLY.has(tag!);
    const fills = (!shape && colours(attributes!)) || outer.fills;
    if (!shape && !fills && FILLED.has(tag!)) text = true;
    if (!shape && tag === 'image') own = true;
    if (!attributes!.endsWith('/')) open.push({ fills, shape });
  }
  return own ? (text ? 'both' : 'own') : 'text';
}

/**
 * The text as it goes in a quoted `url()`, readable where it can be. The quotes and the
 * parentheses are escaped too: a `url(#shade)` inside the drawing is not one of the sheet's.
 */
function encode(svg: string): string {
  return svg
    .replace(/\s+/gu, ' ')
    .replace(/["'()<>#%{}\\^`|]/gu, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
    .replace(/[^\u0020-\u007E]+/gu, (text) => encodeURIComponent(text));
}
