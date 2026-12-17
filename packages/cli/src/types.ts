/**
 * The plan types (SDD-22 §3.2). Every command is expressed as PLAN → APPLY: the `plan*`
 * functions read the disk and never write, `apply` is the only writer. That is what makes
 * `--dry-run` exact — it is literally the plan without `apply`, not a second simulation
 * that can drift — and what makes every command testable without touching the filesystem.
 */

import type { Diagnostic } from '@fudic/compiler';
import type { FileDiagnostic, ProjectDiagnostic } from '@fudic/diagnostics';

/**
 * A file the plan creates, or an existing file it rewrites (`before` = its current text). A
 * file that is not text — a font — is created from its `bytes`, copied as they are.
 */
export type FileChange =
  | { readonly kind: 'create'; readonly path: string; readonly contents: string }
  | { readonly kind: 'create'; readonly path: string; readonly bytes: Uint8Array }
  | {
      readonly kind: 'modify';
      readonly path: string;
      readonly contents: string;
      readonly before: string;
    };

/**
 * An effect that is not a file: `pnpm install`, `git init`, the initial commit. `apply`
 * runs them AFTER writing the files, in order; `--dry-run` lists them without running.
 * Without this the plan would be a lie: `fudic new` would do things it does not describe.
 */
export interface PlanCommand {
  readonly command: string;
  readonly args: readonly string[];
  /** Relative to `cwd`. */
  readonly dir: string;
  /**
   * Its output is kept and shown only if it fails (BUG-50 §6.2): an install or a commit is a
   * line of the report, not a screen of it. Absent ⇒ the user sees it as it runs.
   */
  readonly quiet?: true;
  /** How the report names it, when what runs is not what a person types: `fudic add cloudflare`. */
  readonly shown?: string;
}

/**
 * A `PlanCommand` that did not succeed, and how.
 *
 * `status` is the exit code, or `null` when the process never ran at all — a missing `pnpm`
 * and a `pnpm install` that resolved nothing are different failures, and the message the user
 * gets has to be able to tell them apart.
 */
export interface CommandFailure {
  readonly command: PlanCommand;
  readonly status: number | null;
}

/**
 * A CLI error that does NOT come from a source file: an invalid tag, a collision, a
 * missing connector. It cannot be a source diagnostic — that requires a span, and here there
 * is no source to point at. Faking one would be exactly the lie SDD-22 §5 forbids. So it is
 * about a file, or about nothing in particular (SDD-50).
 */
export type CliError = FileDiagnostic | ProjectDiagnostic;

/**
 * A compiler diagnostic plus the file it belongs to. The span alone is not actionable in
 * a tool that reads several files in one command — the editor knows which buffer it is
 * in, a CLI does not.
 */
export interface PlanDiagnostic {
  /** Path relative to `cwd`. */
  readonly file: string;
  readonly diagnostic: Diagnostic;
}

export interface Plan {
  readonly changes: readonly FileChange[];
  /**
   * Files the plan removes, relative to `cwd`, after writing `changes`. Only `fudic translate`
   * removes one: the catalog of a component that no longer has a message (SDD-58 §4.10).
   */
  readonly deletions?: readonly string[];
  readonly commands: readonly PlanCommand[];
  /** From the compiler, with spans, over foreign files the CLI had to read. */
  readonly diagnostics: readonly PlanDiagnostic[];
  /** From the CLI, span-less. A plan with a non-empty `errors` is never applied. */
  readonly errors: readonly CliError[];
  /**
   * What the command tells the user once it is applied, in their words (BUG-50 §6): what was
   * created, how to run it, what to do next. Absent ⇒ one `create`/`modify` line per file.
   * Never shown under `--dry-run`, which lists the plan, nor in `--json`.
   */
  readonly report?: readonly string[];
}

export interface BaseOptions {
  readonly cwd: string;
  readonly force: boolean;
}

export type PackageManager = 'pnpm' | 'npm' | 'yarn';

/**
 * `fudic fmt`. The five formatter options of SDD-26 §3 plus `--check`.
 *
 * They are carried here rather than read from a file because SDD-26 §7 has no config file:
 * the options come from the editor's settings or from this command line, and nowhere else.
 */
export interface FmtOptions extends BaseOptions {
  /** Report what would change and exit non-zero, without writing (for CI). */
  readonly check: boolean;
  readonly printWidth: number;
  readonly tabWidth: number;
  readonly useTabs: boolean;
  readonly quote: 'double' | 'single';
  readonly endOfLine: 'lf' | 'crlf' | 'auto';
}

export interface NewOptions extends BaseOptions {
  /**
   * The application's identity, written into `fudic.json`. It defaults to the name the
   * command was given — written, never derived from the directory or from the npm name,
   * because both of those change for reasons that have nothing to do with who the app is.
   *
   * **It is never changed afterwards.** It namespaces the Service Worker caches, and the
   * caches of a previous value are purged by nobody, ever (BUG-33 §2.4).
   */
  readonly id: string;
  /** What `g component` proposes here. `''` ⇒ `fudic.json` does not carry the field. */
  readonly prefix: string;
  readonly pm: PackageManager;
  readonly install: boolean;
  readonly git: boolean;
  /** `--sw`: write `sw.json` and `sw.headers`. Off by default; `fudic g sw` adds them later. */
  readonly sw: boolean;
  readonly layout: AppLayout;
  readonly target: string;
  /**
   * `--locale`, as given (SDD-71 §3.6). Absent ⇒ `fudic.json` carries no `locales` and the app
   * is `DEFAULT_LOCALE`. Checked and canonicalized before anything is written.
   */
  readonly locale?: string;
  /**
   * `--bare` (CLI-33): the app's home is a bare `<h1>`, not the welcome page and its counter.
   * Absent ⇒ the welcome page.
   */
  readonly bare?: boolean;
}

/**
 * The frame of a new app's pages: one of its own (`--layout <name>`, `_layout` by default), one
 * it does not own — a library's, by its specifier (`--layout @shop/ui/layouts/main.fud`). Never
 * none: every page links a layout (SDD-88).
 */
export type AppLayout = { readonly own: string } | { readonly href: string };

/**
 * `fudic new <nombre> --workspace` (SDD-44 §3.2). It inherits everything `fudic new` takes,
 * because the app it creates is the one `fudic new` creates.
 *
 * What it starts with is the user's choice (decision of Pedro, 2026-10-18): nothing, an app
 * (`--app`), libraries (`--lib`), or both.
 */
export interface WorkspaceOptions extends NewOptions {
  /** `--app`: the first app's name. Absent ⇒ no app. */
  readonly app?: string;
  /**
   * `--uses`: libraries created with the workspace, in `libs/`, that the first app depends on
   * (BUG-50 §3.2; decision of Pedro, 2026-10-18: a new workspace has no library to name).
   */
  readonly uses: readonly string[];
  /** `--lib`: libraries created with the workspace that no app uses yet. */
  readonly libs: readonly string[];
}

/**
 * What `fudic g app` and `fudic g lib` share (SDD-44 §3.2).
 *
 * `dir` hangs from the WORKSPACE ROOT, not from `cwd`: `cd apps/tienda && fudic g app admin`
 * has to put the new app beside the old one, never inside it.
 */
export interface ProjectOptions extends BaseOptions {
  readonly dir: string;
  /** What `g component` proposes here. `''` ⇒ `fudic.json` does not carry the field. */
  readonly prefix: string;
  /** Workspace libraries this project depends on. */
  readonly uses: readonly string[];
}

export interface AppOptions extends ProjectOptions {
  /** Written, never derived from the directory nor from the npm name (§4.4). */
  readonly id: string;
  /** `--sw`: write `sw.json` and `sw.headers`, as `fudic new --sw` does. */
  readonly sw: boolean;
  readonly layout: AppLayout;
  /** `--locale`, as given (SDD-71 §3.6): what `fudic new --locale` is. */
  readonly locale?: string;
  /**
   * `--base`, as given. Absent ⇒ `/` for the first app of the workspace, `/<name>/` for the
   * others (BUG-50 §3.2).
   */
  readonly base?: string;
}

/**
 * What the three generators share since SDD-44: the project the piece goes to.
 *
 * `dir` stays relative to the PROJECT, and `--cwd` keeps its meaning — the root to operate
 * on. What changed is that the project's root is searched from `cwd` upwards (§4.3).
 */
export interface TargetedOptions extends BaseOptions {
  /** A project's directory name. Absent ⇒ the nearest `fudic.json` at or above `cwd`. */
  readonly project?: string;
}

/** `fudic g style` (BUG-50 §4.7, CLI-10). */
export interface StyleOptions extends TargetedOptions {
  /** `--chosen`: in `styles`, a sheet each component chooses, not in `globalStyles`. */
  readonly chosen: boolean;
}

/** `fudic g error-page` (SDD-88 §3.3): the project, and the layout its error page links. */
export interface ErrorPageOptions extends TargetedOptions {
  /** `--layout <href>`; absent ⇒ the one `g page` would choose (an app) or `src/layouts/_layout.fud` (a library). */
  readonly layout?: string;
}

export interface ComponentOptions extends TargetedOptions {
  readonly dir: string;
  readonly wireInto: readonly string[];
  readonly style: boolean;
  readonly slot: boolean;
  /** Write its unit test in its folder; `--skip-test` is `false` (BUG-50 §4.3). */
  readonly test: boolean;
  /** Write its `.fudspec` and its fixture in its folder; `--skip-spec` is `false` (BUG-50 §4.3). */
  readonly spec: boolean;
}

/** `fudic g spec <component>` (SDD-53 §4.1): only the project the component is in. */
export type SpecOptions = TargetedOptions;

/** `fudic g term <block> <name>` (SDD-53 §4.2), its arguments as given, checked by the plan. */
export interface TermOptions extends TargetedOptions {
  readonly block: string;
  /** Every `--param`, in order, as written: `<name>:<type>`. */
  readonly params: readonly string[];
}

export interface PageOptions extends TargetedOptions {
  readonly dir: string;
  /** Path of the layout `.fud`, relative to `cwd`; absent ⇒ resolve the nearest (SDD-88: never none). */
  readonly layout?: string;
  readonly server: boolean;
  /** `null` ⇒ every `@RenderSection` of the layout chain. */
  readonly sections: readonly string[] | null;
  /** Write its unit test beside it; `--skip-test` is `false` (BUG-50 §4.4). */
  readonly test: boolean;
}

/** `fudic g snippet <file> <name>`: a snippet added to a file of snippets. */
export interface SnippetOptions extends TargetedOptions {
  /** The snippet file's name, without `.fud`: `ui` is `src/snippets/ui.fud`. */
  readonly file: string;
  readonly dir: string;
  /** Add its unit test to the file's; `--skip-test` is `false`. */
  readonly test: boolean;
}

export interface LayoutOptions extends TargetedOptions {
  readonly dir: string;
  /** One `@RenderSection(name)` per name. None is mandatory: SDD-21 §4.2. */
  readonly sections: readonly string[];
  /** Emit `@RenderHead()` inside the `<head>` (decision 86). */
  readonly head: boolean;
  /** Write its unit test beside it; `--skip-test` is `false` (BUG-50 §4.4). */
  readonly test: boolean;
  /** Write its stylesheet in `src/styles/` and link it; `--no-style` is `false` (CLI-7). */
  readonly style: boolean;
}

/**
 * `fudic translate` (SDD-58 §3.5): the project to translate, and nothing else. Its languages are
 * the project's own `locales`; there is no flag that could disagree with them.
 */
export type TranslateOptions = TargetedOptions;

/** What `fudic translate` found for one locale, for the summary the binary prints. */
export interface LocaleSummary {
  readonly locale: string;
  /** Messages in its catalog after the merge. */
  readonly total: number;
  /** Messages its catalog did not have. */
  readonly added: number;
  /** Messages whose text changed under a translation: `review` set. */
  readonly review: number;
  /** Messages with no translation, or an empty one. */
  readonly missing: number;
}

/** The plan of `fudic translate`: a plan, plus the summary per locale. */
export interface TranslatePlan extends Plan {
  readonly summary: readonly LocaleSummary[];
}

/** The empty plan: the neutral element every builder starts from. */
export const EMPTY_PLAN: Plan = { changes: [], commands: [], diagnostics: [], errors: [] };

/** `fudic dev` and `fudic preview` (BUG-50 §4.5): which apps, and the one port they share. */
export interface ServeOptions extends TargetedOptions {
  readonly port: number;
  /** `--https`: the proxy in HTTPS and HTTP/2 with the development certificate (SDD-90 §3.4). */
  readonly https?: true;
}

/** `fudic g lib` (SDD-44, BUG-50 §4.7). */
export type LibOptions = ProjectOptions;

/** `fudic g guide [name]`: where its library goes in a workspace (`--dir`, `libs` by default). */
/** `fudic guide eject` (SDD-89 §3.7): every file of the guide with `--all`. */
export interface GuideEjectOptions extends TargetedOptions {
  readonly all: boolean;
}

/** `fudic add <module>` (BUG-50 §4.6). */
export interface AddOptions extends TargetedOptions {
  /** `--locales es,en`, with `add i18n`: written as `"locales"` in `fudic.json`. */
  readonly locales: readonly string[];
  /** `--site <url>`, with `add i18n`: the app's public origin, `"site"` in `fudic.json`. */
  readonly site?: string;
  /** `fudic add agent <agent>`: the agent whose MCP file to write (CLI-20). */
  readonly agent?: string;
  /** `--only`, with `add agent`: take the server out of the other agents' files. */
  readonly only: boolean;
  /** `--group <name>`, with a deploy target: its `deploy.group` (SDD-92 §3.6). */
  readonly group?: string;
}

/** `fudic g service <name>` (BUG-50 §4.7). */
export interface ServiceOptions extends TargetedOptions {
  /** Not registered in the root: a component provides it (`--provided`). */
  readonly provided: boolean;
  /** Write its unit test; `--skip-test` is `false`. */
  readonly test: boolean;
}

/** `fudic g form <name>` (BUG-50 §4.7). */
export interface FormOptions extends TargetedOptions {
  /** Write its unit test; `--skip-test` is `false`. */
  readonly test: boolean;
}

/** `fudic g pipe` (SDD-71 §3.6). */
export interface PipeOptions extends TargetedOptions {
  /** What it formats, the type of its `on` line: `--on`, `str` when not given. */
  readonly on: string;
}

/** `fudic g middleware` (CLI-12): the halves it declares; neither given ⇒ the server's. */
export interface MiddlewareOptions extends TargetedOptions {
  readonly client: boolean;
  readonly server: boolean;
}

/** Where a rule runs, as its `runs` line says. */
export type RuleRuns = 'both' | 'server' | 'remote';

/** `fudic g rule` (CLI-12). */
export interface RuleOptions extends TargetedOptions {
  /** `--runs`, `both` when not given. */
  readonly runs: RuleRuns;
}

/** `fudic g showcase [<library>]` (SDD-66 §3.2). */
export interface ShowcaseOptions extends TargetedOptions {
  /** The library of the workspace to show; absent ⇒ the components of the app itself. */
  readonly library?: string;
  /** `--app`: the app that shows the library. */
  readonly app: string;
}
