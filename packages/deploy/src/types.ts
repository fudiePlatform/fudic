/**
 * The contract between `fudic deploy` and a connector: what the build hands over (`BuiltApp`, in
 * `.fudic/edge/deploy.json`), what goes out together (`DeployUnit`), and what a connector does with
 * it. Nothing here names a platform.
 */

import type { DeployConfig } from '@fudic/config';
import type { FudDiagnostic } from '@fudic/diagnostics';
import type { AssetHeaders } from '@fudic/transport';

/** One page the build wrote. */
export interface BuiltPage {
  /** Its path without `base`: `/`, `/blog/hola`. */
  readonly path: string;
  /** `false`: it kept its nonce token, and only a server that fills one serves it. */
  readonly static: boolean;
  /**
   * Its `Link` values — what its `103` and its response announce — as the index of their list in
   * the app's `links`, which holds each list once: most pages announce the same runtime.
   */
  readonly link: number;
}

/** The app as built: `.fudic/edge/deploy.json`. */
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
  /** Each list of `Link` values the pages announce, once; a page names its list by index. */
  readonly links: readonly (readonly string[])[];
  /** What every page response carries besides its own `<meta>`: `page.headers` without the policy's `<meta>` part. */
  readonly pageHeaders: Readonly<Record<string, string>>;
  readonly assetsHeaders: readonly AssetHeaders[];
  /** `sw.headers`, when the app has a Service Worker. */
  readonly swHeaders?: Readonly<Record<string, string>>;
  /** The files that govern updates, by path without `base`: never cached (the manifest, the worker). */
  readonly ownFiles: { readonly manifest: string; readonly worker?: string };
  /** Whether some function receives a file. */
  readonly uploads: boolean;
  /** The largest file a call may send, in bytes; `0` without uploads. */
  readonly maxUpload: number;
  /** Where that limit is written: `serve.uploads.maxFileSize`, or the `max-size` of a slot (`<id> <fn>.<slot>`). */
  readonly maxUploadField?: string;
  /** Its `deploy` of `fudic.json`. */
  readonly deploy?: DeployConfig;
  /**
   * Whether the app asks for source maps (Vite's `build.sourcemap`): a connector publishes the
   * maps of its server only then. Absent in a `deploy.json` written before it existed: none.
   */
  readonly sourcemap?: boolean;
}

/** A group: the apps that go out together (one Worker, on Cloudflare). */
export interface DeployUnit {
  /** The `group`. */
  readonly name: string;
  readonly apps: readonly BuiltApp[];
  /**
   * The apps whose runtime the unit carries: every app with `deploy` of the project, so two groups
   * on one domain each answer the `/_fudic/` requests that reach them.
   */
  readonly runtime: readonly BuiltApp[];
}

/**
 * What a file of a unit is; the connector decides from it who serves it.
 *
 *  - `immutable`: its name changes with its bytes (the runtime, Vite's `assets/`);
 *  - `page`: a prerendered page that goes as it is;
 *  - `dynamic-page`: a prerendered page that kept its nonce token: only the server serves it;
 *  - `own`: a file that governs updates, the manifest or the Service Worker;
 *  - `other`: the rest (`/logo.svg`).
 */
export type FileKind = 'immutable' | 'page' | 'dynamic-page' | 'own' | 'other';

/** One file of a unit, where it goes. */
export interface LaidFile {
  /** The file on disk. */
  readonly from: string;
  /** The URL path it is served at: the app's `base` in front, or the origin's root for the runtime. */
  readonly path: string;
  readonly kind: FileKind;
  /** The app it comes from. */
  readonly app: BuiltApp;
  /** For a page, its path as asked (without `index.html`, with `base`): `/admin/about`. */
  readonly page?: string;
}

/** One rule of a header plan: a URL pattern (`/**`, `/admin/assets/**`, `/about`) and its headers. */
export interface HeaderRule {
  readonly pattern: string;
  /** `''` is a header that must NOT go out there, whatever a less specific rule says. */
  readonly headers: Readonly<Record<string, string>>;
}

/**
 * What every file the host serves carries, in no host's format. The rules go most specific first,
 * and for each header the first rule that matches a path and names it decides.
 */
export interface HeaderPlan {
  readonly rules: readonly HeaderRule[];
  readonly diagnostics: readonly FudDiagnostic[];
}

/** A JSON Schema, as a connector describes its `deploy.<target>`. */
export type JsonSchema = Readonly<Record<string, unknown>>;

/** The result of a command a connector runs. */
export interface CommandResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** What a connector is given to work with: never `process` directly, so a test hands its own. */
export interface DeployIo {
  /** Where the CLI runs: the app, or the workspace's root. */
  readonly root: string;
  /** A line for the person who runs the command. */
  log(line: string): void;
  /** Runs a command of the project (`wrangler`), from `cwd` (default `root`). */
  run(
    command: string,
    args: readonly string[],
    options?: { readonly cwd?: string; readonly env?: Readonly<Record<string, string>>; readonly stream?: boolean },
  ): Promise<CommandResult>;
  /** Starts a command that runs until stopped (`wrangler dev`); each line it writes goes to `line`. */
  start(
    command: string,
    args: readonly string[],
    options: { readonly cwd?: string; readonly env?: Readonly<Record<string, string>>; readonly line: (text: string) => void },
  ): RunningCommand;
}

/** A command that runs until it is stopped. */
export interface RunningCommand {
  /** Settles with its exit code when it ends on its own or is stopped. */
  readonly exited: Promise<number>;
  /** Stops it; resolves once it has exited. */
  stop(): Promise<number>;
}

/** A unit prepared for its platform. */
export interface Prepared {
  readonly unit: DeployUnit;
  /** Where the connector wrote what the platform takes. */
  readonly dir: string;
  /** What the preparation found: an error stops the build. */
  readonly diagnostics: readonly FudDiagnostic[];
}

/** A prepared unit served as its platform would serve it. */
export interface RunningPreview {
  /** The URL it answers at, once it does. */
  readonly ready: Promise<string>;
  /** Stops it. */
  close(): Promise<void>;
}

/** What publishing gave. */
export interface DeployResult {
  /** The public URLs of the unit. */
  readonly urls: readonly string[];
  /** The platform's id of what was published, when it has one. */
  readonly version?: string;
  /** The command that puts back what was there before, as the person would type it. */
  readonly undo?: string;
  readonly diagnostics: readonly FudDiagnostic[];
}

/** How `fudic deploy` asks a connector to publish. */
export interface DeployOptions {
  /** Say what would be published, publish nothing. */
  readonly dryRun: boolean;
  /** `fudic deploy --env <name>`: where to publish instead of the default. What it is, the connector says. */
  readonly env?: string;
}

/** What `fudic add <target>` knows of the app. */
export interface ScaffoldInput {
  /** The app's folder. */
  readonly root: string;
  /** Its `id`. */
  readonly id: string;
  /** Its deploy group. */
  readonly group: string;
  /** The workspace's root, when the app is one of several. */
  readonly workspace?: string;
}

/** What `fudic add <target>` writes and installs. */
export interface ScaffoldPlan {
  /**
   * Files to write, by absolute path; one that exists is kept as it is. `about` is what `fudic add`
   * says of it after its path; without it, `yours`.
   */
  readonly files: readonly { readonly path: string; readonly content: string; readonly about?: string }[];
  /** Packages to install as dev dependencies, with their exact versions. */
  readonly devDependencies: Readonly<Record<string, string>>;
  /** Type files the app's `tsconfig.json` includes (`worker-configuration.d.ts`). */
  readonly types: readonly string[];
  /** Packages whose install scripts must run: pnpm's `allowBuilds` (Wrangler's `esbuild`, `workerd`). */
  readonly allowBuilds: readonly string[];
  /** What git must not keep, in the `.gitignore` of `dir`: the platform's local secrets and state. */
  readonly ignored: { readonly dir: string; readonly entries: readonly string[] };
}

/** A deploy connector: its package exports one as `connector`. */
export interface Connector {
  /** Its package's name; fudic's own use their short name (`cloudflare`). */
  readonly target: string;
  /** The `CONTRACT` it was written against: `import { CONTRACT } from '@fudic/deploy'`. */
  readonly contract: number;
  /** The JSON Schema of `deploy.<target>` in `fudic.json`. */
  readonly schema: JsonSchema;
  /** Modules the server build leaves as imports for the platform (`cloudflare:*`). */
  external(id: string): boolean;
  /** What dev and tests resolve those modules to, in Node: specifier → file. */
  devAliases(root: string): Promise<Readonly<Record<string, string>>>;
  /** Writes what the platform takes, and checks it. Errors are diagnostics, never a throw. */
  prepare(unit: DeployUnit, io: DeployIo): Promise<Prepared>;
  /** Serves the prepared unit as the platform would, on `port`. */
  preview(prepared: Prepared, port: number, io: DeployIo): RunningPreview;
  /** Publishes it; resolves with its public URLs. */
  deploy(prepared: Prepared, io: DeployIo, options: DeployOptions): Promise<DeployResult>;
  /** The files `fudic add <target>` writes and the packages it installs. */
  scaffold(project: ScaffoldInput): ScaffoldPlan;
}
