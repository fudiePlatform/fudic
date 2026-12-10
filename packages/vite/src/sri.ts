/**
 * Subresource Integrity for the two entries a page's `<head>` names, the coordinator and the
 * worker registrar (finding 128): `<script src integrity>`, what HTTP Observatory scores.
 *
 * The hash has to be the one of the file as WRITTEN, and the head that names it is rendered
 * before that: by the prerender, the edge chunk and the Service Worker's route chunks, all inside
 * `generateBundle`. So the head is handed a placeholder, one per entry, the same length as a
 * SHA-384 integrity; once the build is on disk, `fillIntegrity` hashes each entry's file and
 * writes its integrity over every placeholder. Same length, so no offset moves and every source
 * map stays valid.
 */

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** What every placeholder starts with: a valid integrity prefix, so nothing reads it as broken. */
const PREFIX = 'sha384-FUDICSRI';

/** The length of a SHA-384 integrity: `sha384-` and 64 characters of base64. */
const LENGTH = 'sha384-'.length + 64;

const PLACEHOLDER = /sha384-FUDICSRI\d{6}A+/gu;

/** The placeholder of entry `index`: `sha384-FUDICSRI000001AAA…`, 71 characters. */
export function placeholderOf(index: number): string {
  return `${PREFIX}${String(index).padStart(6, '0')}`.padEnd(LENGTH, 'A');
}

/** `sha384-<base64>` of `bytes`, as `integrity` takes it. */
export function integrityOf(bytes: Uint8Array): string {
  return `sha384-${createHash('sha384').update(bytes).digest('base64')}`;
}

/** The entries of one build: the placeholder each URL was handed. */
export class IntegrityTable {
  private readonly byUrl = new Map<string, string>();

  /** The placeholder for `url`, the same every time it is asked; `''` for no URL, and no attribute. */
  placeholder(url: string): string {
    if (url === '') return '';
    let held = this.byUrl.get(url);
    if (held === undefined) {
      held = placeholderOf(this.byUrl.size + 1);
      this.byUrl.set(url, held);
    }
    return held;
  }

  entries(): readonly (readonly [url: string, placeholder: string])[] {
    return [...this.byUrl];
  }
}

/** The text files a placeholder may be in: the pages, and the chunks that render them. */
const TEXT = /\.(?:html|js|mjs)$/u;

function textFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return textFiles(path);
    return TEXT.test(name) ? [path] : [];
  });
}

/**
 * Writes the integrity of each entry of `table` over its placeholder, in every page and chunk
 * under `dirs`. `fileOf` says where an entry's URL was written; one that was not written leaves
 * its placeholder, which a browser refuses, so it is reported instead: the returned URLs.
 */
export function fillIntegrity(
  dirs: readonly string[],
  table: IntegrityTable,
  fileOf: (url: string) => string,
): readonly string[] {
  const values = new Map<string, string>();
  const missing: string[] = [];
  for (const [url, placeholder] of table.entries()) {
    const file = fileOf(url);
    if (existsSync(file)) values.set(placeholder, integrityOf(readFileSync(file)));
    else missing.push(url);
  }
  if (values.size === 0) return missing;
  for (const path of dirs.flatMap(textFiles)) {
    const text = readFileSync(path, 'utf8');
    if (!text.includes(PREFIX)) continue;
    writeFileSync(path, text.replace(PLACEHOLDER, (found) => values.get(found) ?? found));
  }
  return missing;
}
