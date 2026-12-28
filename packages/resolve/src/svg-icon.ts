/**
 * One icon of the guide, from its `.svg` to the value of its custom property.
 *
 * A small reader and not an XML parser: it asks the three things an icon cannot do without —
 * that the file is one `<svg>`, that it has a `viewBox`, that its name can be a custom
 * property's — and takes out what a browser does not draw. What it cannot know is whether the
 * drawing is any good, and `/_guide` shows that.
 */

/** Why a file of `icons/` is no icon. */
export type IconProblem = 'name' | 'svg' | 'viewBox';

/** `close`, `arrow-up`, `h1`: what can follow `--guide-icon-` and be typed without quoting. */
const ICON_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** What precedes the root and draws nothing: a byte order mark, the declaration, a doctype. */
const PROLOG = /^\uFEFF?\s*(?:<\?[\s\S]*?\?>\s*)*(?:<!DOCTYPE[^>[]*(?:\[[\s\S]*?\]\s*)?>\s*)?/iu;

/** The root's opening tag, its attributes in quotes, where a `>` may be. */
const ROOT = /^<svg(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/u;

/**
 * The CSS value of the icon `name` drawn by `svg` — `url("data:image/svg+xml,…")` —, or why it
 * is none. Never throws.
 */
export function readIcon(name: string, svg: string): { readonly value: string } | { readonly problem: IconProblem } {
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
  return { value: `url("data:image/svg+xml,${encode(namespaced)}")` };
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
