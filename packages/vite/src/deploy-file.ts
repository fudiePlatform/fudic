/**
 * `.fudic/edge/deploy.json` (SDD-92 §3.2): the app as built, for any server or deploy adapter.
 * What it serves as files and what only its server answers, and the headers of each, read without
 * running anything of the build.
 */

import type { Uploads } from '@fudic/api';
import { staticPageHeaders, type ManifestHeaders } from '@fudic/transport';

/** One page the build wrote. */
export interface BuiltPage {
  /** Its path without `base`: `/`, `/blog/hola`. */
  readonly path: string;
  /** `false`: it kept its nonce token, and only a server that fills one serves it. */
  readonly static: boolean;
  /** Its `Link` values: what its `103` and its response announce. */
  readonly link: readonly string[];
}

/** The app as built (`deploy.json`). */
export interface BuiltApp {
  /** `fudic.json`'s `id`; `''` when it declares none. */
  readonly id: string;
  /** The app's folder. */
  readonly root: string;
  /** Vite's `base`, with its trailing slash. */
  readonly base: string;
  /** Vite's `outDir`: what a file server serves under `base`. */
  readonly dist: string;
  /** `.fudic/edge/server.mjs`: what a server mounts. */
  readonly server: string;
  /** Where the shared runtime and the libraries' publications live on the origin: `/_fudic/`. */
  readonly runtimePrefix: string;
  readonly pages: readonly BuiltPage[];
  /** What every page response carries besides its own `<meta>`: `page.headers` without the policy's `<meta>` part. */
  readonly pageHeaders: Readonly<Record<string, string>>;
  readonly assetsHeaders: ManifestHeaders['assets'];
  /** `sw.headers`, when the app has a Service Worker. */
  readonly swHeaders?: Readonly<Record<string, string>>;
  /** Whether some function receives a file. */
  readonly uploads: boolean;
  /** The largest file a call may send, in bytes; `0` without uploads. */
  readonly maxUpload: number;
  /** Where that limit is written: `serve.uploads.maxFileSize`, or the `max-size` of a slot (`<id> <fn>.<slot>`). */
  readonly maxUploadField?: string;
}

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
  readonly pages: readonly BuiltPage[];
  readonly headers: ManifestHeaders;
  /** Whether the app has a Service Worker: only then does `sw.headers` say anything. */
  readonly serviceWorker: boolean;
  readonly uploads: Uploads;
  /** `serve.uploads.maxFileSize`, when `fudic.json` writes it. */
  readonly maxFileSize?: number;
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
  return {
    id: input.id,
    root: posix(input.root),
    base: input.base,
    dist: posix(input.dist),
    server: posix(input.server),
    runtimePrefix: input.runtimePrefix,
    pages: [...input.pages].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
    pageHeaders: staticPageHeaders(input.headers),
    assetsHeaders: input.headers.assets,
    ...(input.serviceWorker ? { swHeaders: input.headers.sw } : {}),
    uploads: input.uploads.files,
    maxUpload: upload.bytes,
    ...(upload.field !== undefined ? { maxUploadField: upload.field } : {}),
  };
}

/** `index.html` → `/`, `blog/hola/index.html` → `/blog/hola`: the path a written page is asked at, without `base`. */
export function pagePathOf(fileName: string): string {
  const dir = fileName.replace(/(?:^|\/)index\.html$/u, '');
  return `/${dir}`;
}
