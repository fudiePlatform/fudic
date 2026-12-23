/**
 * `.fudic/edge/deploy.json` (SDD-92 §3.2): the app as built, for any server or deploy connector.
 * What it serves as files and what only its server answers, and the headers of each, read without
 * running anything of the build. Its shape is `BuiltApp` of `@fudic/deploy`.
 */

import type { Uploads } from '@fudic/api';
import type { DeployConfig } from '@fudic/config';
import type { BuiltApp, BuiltPage } from '@fudic/deploy';
import { staticPageHeaders, type ManifestHeaders } from '@fudic/transport';

/** The server's own limit for a file, when neither `serve.uploads` nor its slot says one. */
const DEFAULT_MAX_FILE_SIZE = 10 * 1024 * 1024;

/** What the build knows when it writes `deploy.json`. */
export interface BuiltAppInput {
  readonly id: string;
  readonly root: string;
  readonly base: string;
  readonly dist: string;
  readonly server: string;
  readonly runtimePrefix: string;
  /** Each page the build wrote, with its own `Link` values. */
  readonly pages: readonly (Omit<BuiltPage, 'link'> & { readonly link: readonly string[] })[];
  readonly headers: ManifestHeaders;
  /** The manifest and the worker, by path without `base`. */
  readonly ownFiles: BuiltApp['ownFiles'];
  readonly uploads: Uploads;
  /** `serve.uploads.maxFileSize`, when `fudic.json` writes it. */
  readonly maxFileSize?: number;
  readonly deploy?: DeployConfig;
  /** Vite's `build.sourcemap` is on (`true`, `'inline'` or `'hidden'`). */
  readonly sourcemap: boolean;
}

/** The largest file a call may send, and where that is written. */
function largestUpload(input: BuiltAppInput): { readonly bytes: number; readonly field?: string } {
  if (!input.uploads.files) return { bytes: 0 };
  let largest: { bytes: number; field: string } = {
    bytes: input.maxFileSize ?? DEFAULT_MAX_FILE_SIZE,
    field: 'serve.uploads.maxFileSize',
  };
  for (const limit of input.uploads.limits) if (limit.bytes > largest.bytes) largest = limit;
  return largest;
}

export function builtApp(input: BuiltAppInput): BuiltApp {
  const upload = largestUpload(input);
  const posix = (path: string): string => path.replace(/\\/gu, '/');
  // Each list of `Link` values once, named by index from its pages.
  const links: (readonly string[])[] = [];
  const known = new Map<string, number>();
  const indexOf = (link: readonly string[]): number => {
    const key = JSON.stringify(link);
    let index = known.get(key);
    if (index === undefined) {
      index = links.length;
      links.push(link);
      known.set(key, index);
    }
    return index;
  };
  const pages = [...input.pages]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((page) => ({ path: page.path, static: page.static, link: indexOf(page.link) }));
  return {
    id: input.id,
    root: posix(input.root),
    base: input.base,
    dist: posix(input.dist),
    server: posix(input.server),
    runtimePrefix: input.runtimePrefix,
    pages,
    links,
    pageHeaders: input.headers.static ?? staticPageHeaders(input.headers),
    assetsHeaders: input.headers.assets,
    ...(input.ownFiles.worker !== undefined ? { swHeaders: input.headers.sw } : {}),
    ownFiles: input.ownFiles,
    uploads: input.uploads.files,
    maxUpload: upload.bytes,
    ...(upload.field !== undefined ? { maxUploadField: upload.field } : {}),
    ...(input.deploy !== undefined ? { deploy: input.deploy } : {}),
    sourcemap: input.sourcemap,
  };
}

/** `index.html` → `/`, `blog/hola/index.html` → `/blog/hola`: the path a written page is asked at, without `base`. */
export function pagePathOf(fileName: string): string {
  const dir = fileName.replace(/(?:^|\/)index\.html$/u, '');
  return `/${dir}`;
}
