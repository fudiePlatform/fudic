/**
 * The brand of a project (SDD-89 §3.2): its favicon, its font and its tokens, which are the
 * project's and not the style guide's. `fudic new` writes them into `src/brand/`;
 * `fudic new --workspace` makes them a library, `libs/brand`, every app and library of the
 * workspace depends on — and where the workspace extracts its pieces of the guide. A layout the
 * CLI writes links them, and puts the page's one stylesheet in the page with `fudic:css?inline`.
 * The brand's tokens come after the guide's, so they override only the ones they name.
 */

import { readFileSync } from 'node:fs';
import { CONFIG_FILE } from '@fudic/config';
import { hrefBetween, joinPosix } from '../paths.js';
import { templatePath, templateTree } from '../templates.js';
import { findProjects, workspaceOf } from '../workspace/discover.js';
import { GUIDE_DEPENDENCY, type ScaffoldFile } from './scaffold.js';
import type { ReadIo } from '../io.js';
import type { Target } from '../workspace/target.js';

/** Where a standalone app keeps its brand. */
export const BRAND_DIR = 'src/brand';

/** The workspace library that holds the brand, in `libs/`. */
export const BRAND_LIB = 'brand';

/** Where the workspace's brand library keeps the pieces of the guide it extracts. */
export const BRAND_PIECES = 'src/guide';

/** The brand's font, as the layout preloads it. */
const FONT = 'fonts/inter-tight-wght-400-600.woff2';

/**
 * A file as the scaffold writes it: text when it is UTF-8 that reads back to the same bytes — the
 * favicon, the sheet, the licence —, its bytes otherwise — the font.
 */
function asCopied(bytes: Buffer): string | Uint8Array {
  const text = bytes.toString('utf8');
  return Buffer.from(text, 'utf8').equals(bytes) ? text : new Uint8Array(bytes);
}

/** The brand's files in `dir`: `favicon.svg`, `fonts.css`, the font and its licence, and `tokens.css`. */
export function brandFiles(dir: string): readonly ScaffoldFile[] {
  return templateTree('brand').map((file): ScaffoldFile => [
    joinPosix(dir, file),
    asCopied(readFileSync(templatePath(`brand/${file}`))),
  ]);
}

/**
 * The brand as a library of the workspace, `libs/brand` (SDD-89 §3.2): its files under `src/`,
 * exported by name, a `fudic.json` whose `guide.pieces` is where the workspace extracts its pieces,
 * and a dependency on `@fudic/guide`, the guide those pieces replace files of.
 */
export function brandLibFiles(dir: string, pkgName: string): readonly ScaffoldFile[] {
  const manifest = {
    name: pkgName,
    version: '0.0.0',
    private: true,
    type: 'module',
    files: ['src', CONFIG_FILE],
    exports: {
      './fudic.json': './fudic.json',
      './favicon.svg': './src/favicon.svg',
      './fonts.css': './src/fonts.css',
      './fonts/*': './src/fonts/*',
      './tokens.css': './src/tokens.css',
    },
    dependencies: JSON.parse(`{${GUIDE_DEPENDENCY}}`) as Record<string, string>,
  };
  return [
    [joinPosix(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`],
    [
      joinPosix(dir, CONFIG_FILE),
      `${JSON.stringify({ kind: 'lib', guide: { pieces: BRAND_PIECES } }, null, 2)}\n`,
    ],
    [
      joinPosix(dir, 'README.md'),
      [
        `# ${pkgName}`,
        '',
        "The workspace's brand: its favicon, its font and its tokens, which every layout links by package name,",
        `and the pieces of the style guide the workspace makes its own, in \`${BRAND_PIECES}/\`.`,
        '',
        `- \`src/favicon.svg\`: the favicon. Change the file to change it.`,
        `- \`src/fonts.css\` and \`src/fonts/\`: the font. To drop it, delete both and their two links in each layout: the preload and the stylesheet.`,
        `- \`src/tokens.css\`: the colours, fonts and shapes of the brand, over the guide's of the same name.`,
        `- \`${BRAND_PIECES}/\`: \`fudic guide eject <piece>\` copies a piece of \`@fudic/guide\` here; it replaces`,
        '  the package\'s file in every app and library of the workspace.',
        '',
      ].join('\n'),
    ],
    [joinPosix(dir, BRAND_PIECES, '.gitkeep'), ''],
    ...brandFiles(joinPosix(dir, 'src')),
  ];
}

/**
 * The lines of a layout's `<head>` that link the brand from `base` — `../brand` in a standalone
 * app, `@@scope/brand` in a workspace — and the marker of the page's stylesheet. With no brand
 * (`base` absent: a project made before SDD-89), the marker alone. With `sheet`, the layout's own
 * stylesheet goes before the marker, which takes it in with the rest (CLI-7).
 */
export function brandHead(base: string | undefined, sheet?: string): string {
  const own =
    sheet === undefined
      ? []
      : ["    @* The pages' own stylesheet: header, columns, footer. Components do not see it. *@", `    <link rel="stylesheet" href="${sheet}">`];
  const marker = [
    ...own,
    "    @* The page's one stylesheet, in the page: the style guide and every sheet above, pruned. *@",
    '    <link rel="stylesheet" href="fudic:css?inline">',
  ];
  if (base === undefined) return `${marker.join('\n')}\n`;
  return `${[
    '    @* The brand: its favicon, its font fetched with the HTML instead of after the CSS, and its tokens. *@',
    `    <link rel="icon" href="${base}/favicon.svg">`,
    // One attribute per line, as `fudic fmt` leaves a tag longer than a line.
    '    <link',
    '      rel="preload"',
    `      href="${base}/${FONT}"`,
    '      as="font"',
    '      type="font/woff2"',
    '      crossorigin>',
    `    <link rel="stylesheet" href="${base}/fonts.css">`,
    `    <link rel="stylesheet" href="${base}/tokens.css">`,
    ...marker,
  ].join('\n')}\n`;
}

/** `@@<package>`: how a `.fud` names a package in an `href` (the `@` escaped). */
export function brandPackageHref(pkgName: string): string {
  return `@${pkgName}`;
}

/**
 * Where a new layout of `project` links the brand from, or `undefined` when it has none: its
 * `src/brand/` in a standalone app, the workspace library that declares `guide.pieces` in a
 * workspace.
 */
export function brandBaseFor(project: Target, layoutFile: string, io: ReadIo): string | undefined {
  // An app whose `pnpm-workspace.yaml` only keeps its settings has its brand in `src/brand/` (CLI-44).
  const root = workspaceOf(project.path, io);
  if (root === null) {
    const favicon = joinPosix(project.dir, BRAND_DIR, 'favicon.svg');
    return io.exists(joinPosix(project.path, BRAND_DIR, 'favicon.svg'))
      ? hrefBetween(layoutFile, favicon).slice(0, -'/favicon.svg'.length)
      : undefined;
  }
  const brand = findProjects(root, io).find((p) => p.config.kind === 'lib' && p.config.guide?.pieces !== undefined);
  if (brand === undefined) return undefined;
  const manifest = joinPosix(brand.path, 'package.json');
  const name = io.exists(manifest) ? (JSON.parse(io.read(manifest)) as { name?: unknown }).name : undefined;
  return typeof name === 'string' && name !== '' ? brandPackageHref(name) : undefined;
}

/** The brand library's package name in a workspace of `scope`. */
export function brandPackage(scope: string): string {
  return `${scope}/${BRAND_LIB}`;
}

