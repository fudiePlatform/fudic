/**
 * argv → a typed command (SDD-22 §4.1). NOTHING here prompts: no menus, no confirmations,
 * no "did you mean". A CLI that asks cannot go into a script, or CI, or a test, so a
 * missing argument is an exit code with a line that says how to go on, never a selector.
 */

import { COMPONENTS_DIR, LAYOUTS_DIR, ROUTES_DIR } from '@fudic/conventions';
import { MODULES } from './workspace/modules.js';
import { FUD0448, type FUD0448Params } from '@fudic/diagnostics';
import type { Topic } from './help/commands.js';
import { COMMANDS, GENERATES, type UsageError } from './help/usage.js';
import { prefixOf } from './tag.js';
import type { CheckKind } from './plans/check.js';
import { FRONT_PORT, GUIDE_PAGE, type ServeKind } from './serve/workspace.js';
import type { CertAction } from './cert/command.js';
import { APPS_DIR, LIBS_DIR, SNIPPETS_DIR } from './dirs.js';
import type {
  AppLayout,
  AppOptions,
  BaseOptions,
  ComponentOptions,
  ErrorPageOptions,
  FmtOptions,
  GuideEjectOptions,
  LayoutOptions,
  NewOptions,
  PackageManager,
  PageOptions,
  ProjectOptions,
  LibOptions,
  ServiceOptions,
  SnippetOptions,
  FormOptions,
  PipeOptions,
  MiddlewareOptions,
  RuleOptions,
  AddOptions,
  SpecOptions,
  ShowcaseOptions,
  TermOptions,
  ServeOptions,
  StyleOptions,
  TargetedOptions,
  TranslateOptions,
  WorkspaceOptions,
} from './types.js';

export interface GlobalFlags {
  readonly dryRun: boolean;
  readonly json: boolean;
}

export type ParsedCommand =
  | { readonly kind: 'new'; readonly name: string; readonly opts: NewOptions; readonly flags: GlobalFlags }
  | {
      readonly kind: 'workspace';
      readonly name: string;
      readonly opts: WorkspaceOptions;
      readonly flags: GlobalFlags;
    }
  | { readonly kind: 'app'; readonly name: string; readonly opts: AppOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'lib'; readonly name: string; readonly opts: LibOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'service'; readonly name: string; readonly opts: ServiceOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'form'; readonly name: string; readonly opts: FormOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'pipe'; readonly name: string; readonly opts: PipeOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'middleware'; readonly name: string; readonly opts: MiddlewareOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'rule'; readonly name: string; readonly opts: RuleOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'style'; readonly name: string; readonly opts: StyleOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'add'; readonly module: string; readonly opts: AddOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'component'; readonly tag: string; readonly opts: ComponentOptions; readonly flags: GlobalFlags; readonly purpose?: string }
  | { readonly kind: 'page'; readonly route: string; readonly opts: PageOptions; readonly flags: GlobalFlags; readonly purpose?: string }
  | { readonly kind: 'layout'; readonly name: string; readonly opts: LayoutOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'spec'; readonly name: string; readonly opts: SpecOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'flow'; readonly name: string; readonly opts: SpecOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'api'; readonly piece: string; readonly opts: TargetedOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'showcase'; readonly opts: ShowcaseOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'error-page'; readonly opts: ErrorPageOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'sw'; readonly opts: TargetedOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'term'; readonly name: string; readonly opts: TermOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'snippet'; readonly name: string; readonly opts: SnippetOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'fmt'; readonly paths: readonly string[]; readonly opts: FmtOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'translate'; readonly opts: TranslateOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'serve'; readonly serve: ServeKind; readonly opts: ServeOptions; readonly flags: GlobalFlags; readonly page?: string }
  | { readonly kind: 'check'; readonly check: CheckKind; readonly opts: TargetedOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'approve'; readonly piece: string; readonly opts: BaseOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'accept'; readonly piece: string; readonly text: string; readonly opts: BaseOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'history'; readonly piece: string; readonly opts: BaseOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'guide-list'; readonly opts: TargetedOptions; readonly flags: GlobalFlags }
  | { readonly kind: 'cert'; readonly action: CertAction; readonly opts: BaseOptions; readonly flags: GlobalFlags }
  /** `env`: `--env <name>`, where the connector publishes instead of its default. */
  | { readonly kind: 'deploy'; readonly opts: TargetedOptions; readonly env?: string; readonly flags: GlobalFlags }
  | { readonly kind: 'guide-eject'; readonly names: readonly string[]; readonly opts: GuideEjectOptions; readonly flags: GlobalFlags }
  /** `topic: null` is the general help. */
  | { readonly kind: 'help'; readonly topic: Topic | null }
  /** `fudic --version` / `fudic -v`: the version alone. */
  | { readonly kind: 'version' }
  | ({ readonly kind: 'error' } & UsageError);

export type GenerateType = 'component' | 'page' | 'layout' | 'app' | 'lib' | 'guide' | 'service' | 'form' | 'pipe' | 'middleware' | 'rule' | 'style' | 'snippet' | 'spec' | 'flow' | 'term' | 'api' | 'showcase' | 'error-page' | 'sw';

/** Every spelling of a type `fudic generate` takes, aliases included. */
export const GENERATE_TYPES: Readonly<Record<string, GenerateType>> = {
  component: 'component',
  c: 'component',
  page: 'page',
  p: 'page',
  layout: 'layout',
  l: 'layout',
  app: 'app',
  a: 'app',
  lib: 'lib',
  guide: 'guide',
  spec: 'spec',
  s: 'spec',
  flow: 'flow',
  service: 'service',
  form: 'form',
  pipe: 'pipe',
  middleware: 'middleware',
  rule: 'rule',
  style: 'style',
  snippet: 'snippet',
  term: 'term',
  t: 'term',
  api: 'api',
  showcase: 'showcase',
  'error-page': 'error-page',
  sw: 'sw',
};

/** What a `fudic generate <type>` without a name could have been. */
const EXAMPLE: Readonly<Record<GenerateType, string>> = {
  component: 'button',
  page: 'about',
  layout: 'docs',
  app: 'admin',
  lib: 'ui',
  guide: 'guide',
  spec: 'button',
  flow: 'alta-de-usuario',
  service: 'cart',
  form: 'person',
  pipe: 'truncate',
  middleware: 'auth',
  rule: 'alias-taken',
  style: 'theme',
  snippet: 'ui productCard',
  term: 'then cart-has',
  api: 'src/components/button',
  showcase: 'ui',
  'error-page': '',
  sw: '',
};

/** The command a help or an error is about, from what was typed before it. */
function topicOf(positionals: readonly string[]): Topic | null {
  const [command, type] = positionals;
  if (command === 'new' || command === 'fmt' || command === 'translate') return command;
  if (command === 'dev' || command === 'preview' || command === 'test' || command === 'spec' || command === 'build' || command === 'add' || command === 'deploy') return command;
  if (command === 'approve' || command === 'accept' || command === 'history') return command;
  if (command === 'guide' || command === 'cert') return command;
  if (command !== 'generate' && command !== 'g') return null;
  const canonical = type === undefined ? undefined : GENERATE_TYPES[type];
  return canonical === undefined ? 'generate' : `generate ${canonical}`;
}

interface Tokens {
  readonly positionals: readonly string[];
  readonly flags: ReadonlyMap<string, readonly string[]>;
  /** A flag that takes a value and was given none. */
  readonly missing?: string;
}

/** `--flag value`, `--flag=value` and `--boolean`. Repeated flags accumulate. */
function tokenize(argv: readonly string[]): Tokens {
  const positionals: string[] = [];
  const flags = new Map<string, string[]>();
  const valued = new Set(['base', 'cwd', 'pm', 'layout', 'target', 'dir', 'in', 'sections', 'print-width', 'tab-width', 'quote', 'end-of-line', 'id', 'prefix', 'app', 'uses', 'lib', 'project', 'param', 'port', 'locales', 'locale', 'on', 'site', 'purpose', 'runs', 'export', 'group', 'env']);

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (!arg.startsWith('-')) {
      positionals.push(arg);
      continue;
    }
    const bare = arg === '-f' ? 'force' : arg.replace(/^--?/u, '');
    const [name = '', inlineValue] = bare.includes('=') ? splitOnce(bare, '=') : [bare, undefined];
    const previous = flags.get(name) ?? [];

    if (!valued.has(name)) {
      flags.set(name, [...previous, 'true']);
      continue;
    }
    const value = inlineValue ?? argv[i + 1];
    if (value === undefined || value.startsWith('-')) return { positionals, flags, missing: name };
    if (inlineValue === undefined) i += 1;
    flags.set(name, [...previous, value]);
  }
  return { positionals, flags };
}

function splitOnce(text: string, separator: string): [string, string] {
  const at = text.indexOf(separator);
  return [text.slice(0, at), text.slice(at + separator.length)];
}

function single(tokens: Tokens, name: string, fallback: string): string {
  return tokens.flags.get(name)?.at(-1) ?? fallback;
}

function bool(tokens: Tokens, name: string): boolean {
  return tokens.flags.has(name);
}

/**
 * `--purpose "<text>"`: why a component or a page exists, in the user's words — the `started`
 * line its history begins with, as the MCP writes it. Blank is the same as not given.
 */
function purposeOf(tokens: Tokens): { readonly purpose?: string } {
  const purpose = tokens.flags.get('purpose')?.at(-1)?.trim();
  return purpose === undefined || purpose === '' ? {} : { purpose };
}

/** `--sections a,b --sections c` → `['a','b','c']`. */
function list(tokens: Tokens, name: string): readonly string[] | null {
  const raw = tokens.flags.get(name);
  if (raw === undefined) return null;
  return raw
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter((value) => value !== '');
}

/**
 * `--project`, omitted when it was not given.
 *
 * Omitted and not set to `undefined`: with `exactOptionalPropertyTypes` an absent field and a
 * field holding `undefined` are different types, and "absent" is the one that means *resolve
 * it from `cwd`*.
 */
function target(tokens: Tokens): { readonly project?: string } {
  const project = tokens.flags.get('project')?.at(-1);
  return project === undefined ? {} : { project };
}

/** `--locale`, omitted when it was not given: the app is then `DEFAULT_LOCALE` (SDD-71 §3.6). */
function locale(tokens: Tokens): { readonly locale?: string } {
  const value = tokens.flags.get('locale')?.at(-1);
  return value === undefined ? {} : { locale: value };
}

/** A usage error about `topic`, with the lines that say how to go on. */
function fail(params: FUD0448Params, topic: Topic | null, ...hints: string[]): ParsedCommand {
  return { kind: 'error', error: FUD0448(params), topic, hints };
}

/** Any flag outside the accepted set is an error, never a silent no-op. */
function unknownFlag(tokens: Tokens, accepted: readonly string[], topic: Topic): ParsedCommand | null {
  for (const name of tokens.flags.keys()) {
    if (accepted.includes(name)) continue;
    const takes = accepted.filter((flag) => !GLOBAL.includes(flag)).map((flag) => `--${flag}`);
    return fail({ problem: 'unknown-flag', name }, topic, `it takes: ${[...takes, '--dry-run', '--force'].join(', ')}`);
  }
  return null;
}

const GLOBAL = ['dry-run', 'force', 'cwd', 'json', 'help'];

export function parseArgs(argv: readonly string[]): ParsedCommand {
  const tokens = tokenize(argv);
  const topic = topicOf(tokens.positionals);
  if (tokens.missing !== undefined) {
    return fail({ problem: 'flag-needs-value', name: tokens.missing }, topic, `write it as --${tokens.missing} <value>`);
  }
  // Like any CLI: the version alone, not the help it heads (CLI-15).
  if (tokens.positionals.length === 0 && !bool(tokens, 'help') && (bool(tokens, 'version') || bool(tokens, 'v'))) return { kind: 'version' };
  if (bool(tokens, 'help') || tokens.positionals.length === 0) return { kind: 'help', topic };

  const flags: GlobalFlags = { dryRun: bool(tokens, 'dry-run'), json: bool(tokens, 'json') };
  const cwd = single(tokens, 'cwd', '.');
  const force = bool(tokens, 'force');
  const [command = '', ...rest] = tokens.positionals;

  if (command === 'fmt') return parseFmt(tokens, rest, { cwd, force }, flags);
  if (command === 'translate') return parseTranslate(tokens, rest, { cwd, force }, flags);
  if (command === 'dev' || command === 'preview') return parseServe(command, tokens, rest, { cwd, force }, flags);
  if (command === 'test' || command === 'spec' || command === 'build') return parseCheck(command, tokens, rest, { cwd, force }, flags);
  if (command === 'deploy') return parseDeploy(tokens, rest, { cwd, force }, flags);
  if (command === 'new') return parseNew(tokens, rest, { cwd, force }, flags);
  if (command === 'generate' || command === 'g') return parseGenerate(tokens, rest, { cwd, force }, flags);
  if (command === 'add') return parseAdd(tokens, rest, { cwd, force }, flags);
  if (command === 'guide') return parseGuide(tokens, rest, { cwd, force }, flags);
  if (command === 'cert') return parseCert(tokens, rest, { cwd, force }, flags);
  if (command === 'approve' || command === 'accept' || command === 'history') {
    return parseHistory(command, tokens, rest, { cwd, force }, flags);
  }
  return fail({ problem: 'unknown-command', command }, null, `the commands are: ${COMMANDS}`);
}

interface Base {
  readonly cwd: string;
  readonly force: boolean;
}

const FMT_FLAGS = ['check', 'print-width', 'tab-width', 'use-tabs', 'quote', 'end-of-line'];

function parseFmt(tokens: Tokens, rest: readonly string[], base: Base, flags: GlobalFlags): ParsedCommand {
  const unknown = unknownFlag(tokens, [...GLOBAL, ...FMT_FLAGS], 'fmt');
  if (unknown !== null) return unknown;

  const quote = single(tokens, 'quote', 'double');
  if (quote !== 'double' && quote !== 'single') {
    return fail({ problem: 'quote-style', value: quote }, 'fmt', 'use --quote double or --quote single');
  }
  const endOfLine = single(tokens, 'end-of-line', 'lf');
  if (endOfLine !== 'lf' && endOfLine !== 'crlf' && endOfLine !== 'auto') {
    return fail({ problem: 'line-terminator', value: endOfLine }, 'fmt', 'use --end-of-line lf, crlf or auto');
  }
  const printWidth = number(tokens, 'print-width', 100);
  if (printWidth === undefined) return fail({ problem: 'print-width' }, 'fmt', 'e.g. --print-width 100');
  const tabWidth = number(tokens, 'tab-width', 2);
  if (tabWidth === undefined) return fail({ problem: 'tab-width' }, 'fmt', 'e.g. --tab-width 2');

  const opts: FmtOptions = {
    ...base,
    check: bool(tokens, 'check'),
    printWidth,
    tabWidth,
    useTabs: bool(tokens, 'use-tabs'),
    quote,
    endOfLine,
  };
  // No path is every `.fud` under the working directory: a formatter with no argument
  // formats the project, which is what every other one does and what CI will type.
  return { kind: 'fmt', paths: rest.length === 0 ? ['.'] : rest, opts, flags };
}

/**
 * `fudic translate` (SDD-58 §3.5): no argument and no option of its own — the languages are the
 * project's `locales`, and the files are the project's.
 */
function parseTranslate(tokens: Tokens, rest: readonly string[], base: Base, flags: GlobalFlags): ParsedCommand {
  const unknown = unknownFlag(tokens, [...GLOBAL, 'project'], 'translate');
  if (unknown !== null) return unknown;
  const extra = rest[0];
  if (extra !== undefined) {
    return fail(
      { problem: 'unexpected-argument', command: 'translate', value: extra },
      'translate',
      'it translates the app you are in, or the one --project names',
    );
  }
  return { kind: 'translate', opts: { ...base, ...target(tokens) }, flags };
}

const CERT_ACTIONS = ['trust', 'check', 'clean', 'export'] as const;

/** `fudic cert` (SDD-90 §3.1): no argument, and at most one of its flags. */
function parseCert(tokens: Tokens, rest: readonly string[], base: Base, flags: GlobalFlags): ParsedCommand {
  const unknown = unknownFlag(tokens, [...GLOBAL, ...CERT_ACTIONS], 'cert');
  if (unknown !== null) return unknown;
  const one = 'one at a time: --trust, --check, --clean or --export <folder>';
  const extra = rest[0];
  if (extra !== undefined) return fail({ problem: 'unexpected-argument', command: 'cert', value: extra }, 'cert', one);
  const given = CERT_ACTIONS.filter((name) => tokens.flags.has(name));
  const [action, second] = given;
  if (second !== undefined) return fail({ problem: 'unexpected-argument', command: 'cert', value: `--${second}` }, 'cert', one);
  const opts = { cwd: base.cwd, force: base.force };
  if (action === 'export') return { kind: 'cert', action: { kind: 'export', dir: single(tokens, 'export', '.') }, opts, flags };
  return { kind: 'cert', action: { kind: action ?? 'show' }, opts, flags };
}

/** `fudic dev` and `fudic preview` (BUG-50 §4.5): no argument; `--project`, `--port` and `--https` (SDD-90). */
function parseServe(serve: ServeKind, tokens: Tokens, rest: readonly string[], base: Base, flags: GlobalFlags): ParsedCommand {
  const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'port', 'https'], serve);
  if (unknown !== null) return unknown;
  const extra = rest[0];
  if (extra !== undefined) {
    return fail({ problem: 'unexpected-argument', command: serve, value: extra }, serve, 'it serves the apps of the workspace, or the one --project names');
  }
  const port = number(tokens, 'port', FRONT_PORT[serve]);
  if (port === undefined) return fail({ problem: 'port' }, serve, `e.g. --port ${FRONT_PORT[serve]}`);
  const https = bool(tokens, 'https') ? { https: true as const } : {};
  return { kind: 'serve', serve, opts: { ...base, ...target(tokens), port, ...https }, flags };
}

/** `fudic add <module>` (BUG-50 §4.6): `--project`, `--locales` with `i18n`, and `agent <agent> [--only]` (CLI-20). */
function parseAdd(tokens: Tokens, rest: readonly string[], base: Base, flags: GlobalFlags): ParsedCommand {
  const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'locales', 'site', 'only', 'group'], 'add');
  if (unknown !== null) return unknown;
  const [module] = rest;
  if (module === undefined) {
    return fail({ problem: 'add-needs-module' }, 'add', 'it adds di, forms, http, i18n, a library of the workspace, a deploy target or the MCP file of an agent: fudic add forms');
  }
  const locales = list(tokens, 'locales');
  if (locales !== null && module !== 'i18n') {
    return fail({ problem: 'unknown-flag', name: 'locales' }, 'add', 'the locales are those of fudic add i18n --locales es,en');
  }
  const site = tokens.flags.get('site')?.at(-1);
  if (site !== undefined && module !== 'i18n') {
    return fail({ problem: 'unknown-flag', name: 'site' }, 'add', 'the site is that of fudic add i18n --site https://example.com');
  }
  const only = bool(tokens, 'only');
  if (only && module !== 'agent') {
    return fail({ problem: 'unknown-flag', name: 'only' }, 'add', 'it leaves one agent configured: fudic add agent cursor --only');
  }
  const group = tokens.flags.get('group')?.at(-1);
  // A target of fudic's or a connector's package: a module or an agent is never one.
  if (group !== undefined && (module === 'agent' || module in MODULES)) {
    return fail({ problem: 'unknown-flag', name: 'group' }, 'add', 'it names the deploy group: fudic add cloudflare --group shop');
  }
  const agent = module === 'agent' ? rest[1] : undefined;
  return {
    kind: 'add',
    module,
    opts: {
      ...base,
      ...target(tokens),
      locales: locales ?? [],
      ...(site === undefined ? {} : { site }),
      ...(agent === undefined ? {} : { agent }),
      ...(group === undefined ? {} : { group }),
      only,
    },
    flags,
  };
}

/** `fudic test`, `fudic spec` (BUG-50 §3.1) and `fudic build` (CLI-11): no argument; `--project`. */
function parseCheck(check: CheckKind, tokens: Tokens, rest: readonly string[], base: Base, flags: GlobalFlags): ParsedCommand {
  const unknown = unknownFlag(tokens, [...GLOBAL, 'project'], check);
  if (unknown !== null) return unknown;
  const extra = rest[0];
  if (extra !== undefined) {
    return fail({ problem: 'unexpected-argument', command: check, value: extra }, check, 'it runs the project you are in, every project from the workspace root, or the one --project names');
  }
  return { kind: 'check', check, opts: { ...base, ...target(tokens) }, flags };
}

/** `fudic deploy`: no argument; `--project`, `--env`, `--dry-run` and `--json`. */
function parseDeploy(tokens: Tokens, rest: readonly string[], base: Base, flags: GlobalFlags): ParsedCommand {
  const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'env'], 'deploy');
  if (unknown !== null) return unknown;
  const extra = rest[0];
  if (extra !== undefined) {
    return fail({ problem: 'unexpected-argument', command: 'deploy', value: extra }, 'deploy', 'it publishes every group with "deploy", or the group of the app --project names');
  }
  const env = tokens.flags.get('env')?.at(-1);
  return { kind: 'deploy', opts: { ...base, ...target(tokens) }, ...(env === undefined ? {} : { env }), flags };
}

/**
 * `fudic approve <piece>`, `fudic accept <piece> "<text>"` and `fudic history <piece>`: a piece is
 * a component's or a route's `.fud`, or its folder. No option of their own.
 */
function parseHistory(
  command: 'approve' | 'accept' | 'history',
  tokens: Tokens,
  rest: readonly string[],
  base: Base,
  flags: GlobalFlags,
): ParsedCommand {
  const unknown = unknownFlag(tokens, GLOBAL, command);
  if (unknown !== null) return unknown;
  const [piece, text, extra] = rest;
  if (piece === undefined) {
    return fail({ problem: 'needs-argument', command, what: 'a piece' }, command, `name a component's or a route's .fud, or its folder: fudic ${command} src/components/button`);
  }
  if (command !== 'accept') {
    if (text !== undefined) return fail({ problem: 'unexpected-argument', command, value: text }, command, `fudic ${command} takes one piece`);
    return { kind: command, piece, opts: base, flags };
  }
  if (text === undefined || text.trim() === '') {
    return fail({ problem: 'needs-argument', command, what: 'what the client said' }, command, `fudic accept ${piece} "Client accepted it"`);
  }
  if (extra !== undefined) return fail({ problem: 'unexpected-argument', command, value: extra }, command, 'quote the text: fudic accept <piece> "<text>"');
  return { kind: 'accept', piece, text, opts: base, flags };
}

/**
 * `fudic guide list` and `fudic guide eject [name…] [--all]` (SDD-89 §3.7). `eject` with no names
 * and no `--all` is not an error here: in a terminal it asks, and `run` decides that.
 */
function parseGuide(tokens: Tokens, rest: readonly string[], base: Base, flags: GlobalFlags): ParsedCommand {
  const [action, ...names] = rest;
  if (action === 'list') {
    const unknown = unknownFlag(tokens, [...GLOBAL, 'project'], 'guide');
    if (unknown !== null) return unknown;
    if (names[0] !== undefined) return fail({ problem: 'unexpected-argument', command: 'guide list', value: names[0] }, 'guide', 'fudic guide list takes no name');
    return { kind: 'guide-list', opts: { ...base, ...target(tokens) }, flags };
  }
  if (action === 'eject') {
    const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'all'], 'guide');
    if (unknown !== null) return unknown;
    return { kind: 'guide-eject', names, opts: { ...base, ...target(tokens), all: bool(tokens, 'all') }, flags };
  }
  // `fudic dev`, with the banner pointing at the guide's page (CLI-43).
  if (action === 'show') {
    const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'port'], 'guide');
    if (unknown !== null) return unknown;
    if (names[0] !== undefined) return fail({ problem: 'unexpected-argument', command: 'guide show', value: names[0] }, 'guide', 'fudic guide show takes no name');
    const port = number(tokens, 'port', FRONT_PORT.dev);
    if (port === undefined) return fail({ problem: 'port' }, 'guide', `e.g. --port ${FRONT_PORT.dev}`);
    return { kind: 'serve', serve: 'dev', page: GUIDE_PAGE, opts: { ...base, ...target(tokens), port }, flags };
  }
  return fail({ problem: 'needs-argument', command: 'guide', what: 'list, eject or show' }, 'guide', 'fudic guide list   the pieces of the guide', 'fudic guide eject input tokens   make them your own', 'fudic guide show   see it in the browser');
}

/** A numeric flag, or `undefined` when what was given is not one. */
function number(tokens: Tokens, name: string, fallback: number): number | undefined {
  const raw = single(tokens, name, String(fallback));
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function parseNew(tokens: Tokens, rest: readonly string[], base: Base, flags: GlobalFlags): ParsedCommand {
  const unknown = unknownFlag(tokens, [...GLOBAL, 'pm', 'no-install', 'no-git', 'sw', 'layout', 'target', 'id', 'prefix', 'workspace', 'app', 'uses', 'lib', 'locale', 'bare'], 'new');
  if (unknown !== null) return unknown;

  const name = rest[0];
  if (name === undefined) return fail({ problem: 'new-needs-name' }, 'new', 'e.g. fudic new shop');

  const pm = single(tokens, 'pm', 'pnpm');
  if (pm !== 'pnpm' && pm !== 'npm' && pm !== 'yarn') {
    return fail({ problem: 'package-manager', value: pm }, 'new', 'use --pm pnpm, npm or yarn');
  }

  // A workspace starts with what it is asked for — an app with `--app`, libraries with `--lib`,
  // nothing otherwise —, and the app's identity follows the APP, not the directory the monorepo
  // happens to sit in.
  const workspace = bool(tokens, 'workspace');
  const app = single(tokens, 'app', name);
  const layout = layoutChoice(tokens);

  const opts: NewOptions = {
    ...base,
    // The name the command was given, not the directory it lands in nor the npm name: the
    // two of those move, and an id that moves leaves caches nobody purges (§4.3).
    id: single(tokens, 'id', workspace ? app : name),
    prefix: single(tokens, 'prefix', prefixOf(workspace ? app : name)),
    pm: pm as PackageManager,
    install: !bool(tokens, 'no-install'),
    git: !bool(tokens, 'no-git'),
    // No Service Worker unless asked for: `fudic g sw` adds one later.
    sw: bool(tokens, 'sw'),
    layout,
    target: single(tokens, 'target', 'static'),
    ...locale(tokens),
    ...(bool(tokens, 'bare') ? { bare: true } : {}),
  };
  const uses = list(tokens, 'uses') ?? [];
  const libs = list(tokens, 'lib') ?? [];
  if (!workspace) {
    // A library lives in a workspace: an app on its own has none to use, nor a library beside it.
    if (uses.length > 0) return fail({ problem: 'unknown-flag', name: 'uses' }, 'new', 'a library lives in a workspace: fudic new <name> --workspace --uses <lib>');
    if (libs.length > 0) return fail({ problem: 'unknown-flag', name: 'lib' }, 'new', 'a library lives in a workspace: fudic new <name> --workspace --lib <lib>');
    return { kind: 'new', name, opts, flags };
  }
  const named = tokens.flags.has('app');
  // What only an app has, asked of a workspace with none.
  for (const flag of ['uses', 'layout', 'locale', 'bare', 'sw'] as const) {
    if (!named && tokens.flags.has(flag)) {
      return fail({ problem: 'unknown-flag', name: flag }, 'new', `--${flag} is about the first app: add --app <name>`);
    }
  }
  return { kind: 'workspace', name, opts: { ...opts, ...(named ? { app } : {}), uses, libs }, flags };
}

/**
 * `--layout` of a new app. A name is a layout the app gets of its own; an
 * href — anything with a `/` — is one it uses without owning, a library's.
 */
function layoutChoice(tokens: Tokens): AppLayout {
  const layout = single(tokens, 'layout', '_layout');
  return layout.includes('/') ? { href: layout } : { own: layout };
}

function parseGenerate(tokens: Tokens, rest: readonly string[], base: Base, flags: GlobalFlags): ParsedCommand {
  const [written, name] = rest;
  if (written === undefined) {
    return fail({ problem: 'generate-needs-type' }, 'generate', `it generates: ${GENERATES}`);
  }
  // A unit test is not a piece of its own: it comes with the piece it tests (BUG-50 §6.8).
  if (written === 'test') {
    return fail(
      { problem: 'generate-test' },
      'generate',
      `a component comes with its unit test:   fudic g component ${name ?? 'button'}`,
      `it generates: ${GENERATES}`,
    );
  }
  const type = GENERATE_TYPES[written];
  if (type === undefined) {
    return fail({ problem: 'unknown-type', type: written }, 'generate', `it generates: ${GENERATES}`);
  }
  const topic: Topic = `generate ${type}`;
  // `g showcase` alone is the app's own components: the only generator whose name is optional.
  if (type === 'showcase') {
    const unknown = unknownFlag(tokens, [...GLOBAL, 'app'], topic);
    if (unknown !== null) return unknown;
    return { kind: 'showcase', opts: { ...base, ...(name === undefined ? {} : { library: name }), app: single(tokens, 'app', 'showcase') }, flags };
  }
  // `g guide` is `fudic guide eject --all` (SDD-89 §3.7): every file of the guide, made the
  // project's own, and the dependency on @fudic/guide kept. It takes no name.
  if (type === 'guide') {
    const unknown = unknownFlag(tokens, [...GLOBAL, 'project'], topic);
    if (unknown !== null) return unknown;
    if (name !== undefined) return fail({ problem: 'unexpected-argument', command: 'generate guide', value: name }, topic, 'fudic g guide takes no name: it extracts every file of the guide');
    return { kind: 'guide-eject', names: [], opts: { ...base, ...target(tokens), all: true }, flags };
  }
  // `g error-page` has no name: a project has one error page, in a place fixed by its kind (SDD-87).
  if (type === 'error-page') {
    const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'layout'], topic);
    if (unknown !== null) return unknown;
    const layout = tokens.flags.get('layout')?.at(-1);
    return { kind: 'error-page', opts: { ...base, ...target(tokens), ...(layout !== undefined ? { layout } : {}) }, flags };
  }
  // `g sw` has no name: an app has one Service Worker, declared by its `sw.json` and `sw.headers`.
  if (type === 'sw') {
    const unknown = unknownFlag(tokens, [...GLOBAL, 'project'], topic);
    if (unknown !== null) return unknown;
    if (name !== undefined) return fail({ problem: 'unexpected-argument', command: 'generate sw', value: name }, topic, 'fudic g sw takes no name: an app has one Service Worker');
    return { kind: 'sw', opts: { ...base, ...target(tokens) }, flags };
  }
  if (name === undefined) {
    return fail({ problem: 'generate-needs-name', type }, topic, `e.g. fudic g ${type} ${EXAMPLE[type]}`);
  }

  switch (type) {
    case 'app': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'dir', 'id', 'prefix', 'sw', 'uses', 'base', 'layout', 'locale'], topic);
      if (unknown !== null) return unknown;
      const opts: AppOptions = {
        ...base,
        dir: single(tokens, 'dir', APPS_DIR),
        // Written because it was given, not calculated from the directory nor from the npm
        // name: both of those move, and a moved id leaves caches nobody purges (§4.4).
        id: single(tokens, 'id', name),
        prefix: single(tokens, 'prefix', prefixOf(name)),
        sw: bool(tokens, 'sw'),
        uses: list(tokens, 'uses') ?? [],
        layout: layoutChoice(tokens),
        ...locale(tokens),
        ...(tokens.flags.has('base') ? { base: single(tokens, 'base', '/') } : {}),
      };
      return { kind: 'app', name, opts, flags };
    }

    case 'lib': {
      // The style library it used to make is a style guide now, and has a command of its own.
      if (tokens.flags.has('styles-only')) {
        return fail({ problem: 'unknown-flag', name: 'styles-only' }, topic, `a style guide is its own command:   fudic g guide ${name}`);
      }
      const unknown = unknownFlag(tokens, [...GLOBAL, 'dir', 'prefix', 'uses'], topic);
      if (unknown !== null) return unknown;
      const opts: ProjectOptions = {
        ...base,
        dir: single(tokens, 'dir', LIBS_DIR),
        prefix: single(tokens, 'prefix', prefixOf(name)),
        uses: list(tokens, 'uses') ?? [],
      };
      return { kind: 'lib', name, opts, flags };
    }

    case 'service': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'provided', 'skip-test'], topic);
      if (unknown !== null) return unknown;
      return { kind: 'service', name, opts: { ...base, ...target(tokens), provided: bool(tokens, 'provided'), test: !bool(tokens, 'skip-test') }, flags };
    }

    case 'form': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'skip-test'], topic);
      if (unknown !== null) return unknown;
      return { kind: 'form', name, opts: { ...base, ...target(tokens), test: !bool(tokens, 'skip-test') }, flags };
    }

    case 'pipe': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'on'], topic);
      if (unknown !== null) return unknown;
      return { kind: 'pipe', name, opts: { ...base, ...target(tokens), on: single(tokens, 'on', 'str') }, flags };
    }

    case 'middleware': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'client', 'server'], topic);
      if (unknown !== null) return unknown;
      return { kind: 'middleware', name, opts: { ...base, ...target(tokens), client: bool(tokens, 'client'), server: bool(tokens, 'server') }, flags };
    }

    case 'rule': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'runs'], topic);
      if (unknown !== null) return unknown;
      const runs = single(tokens, 'runs', 'both');
      if (runs !== 'both' && runs !== 'server' && runs !== 'remote') {
        return fail({ problem: 'rule-runs', value: runs }, topic, 'use --runs both, server or remote');
      }
      return { kind: 'rule', name, opts: { ...base, ...target(tokens), runs }, flags };
    }

    case 'style': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'chosen'], topic);
      if (unknown !== null) return unknown;
      return { kind: 'style', name, opts: { ...base, ...target(tokens), chosen: bool(tokens, 'chosen') }, flags };
    }

    case 'component': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'dir', 'in', 'no-style', 'slot', 'skip-test', 'skip-spec', 'purpose'], topic);
      if (unknown !== null) return unknown;
      const opts: ComponentOptions = {
        ...base,
        ...target(tokens),
        dir: single(tokens, 'dir', COMPONENTS_DIR),
        wireInto: list(tokens, 'in') ?? [],
        style: !bool(tokens, 'no-style'),
        slot: bool(tokens, 'slot'),
        test: !bool(tokens, 'skip-test'),
        spec: !bool(tokens, 'skip-spec'),
      };
      return { kind: 'component', tag: name, opts, flags, ...purposeOf(tokens) };
    }

    case 'page': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'dir', 'layout', 'server', 'sections', 'skip-test', 'purpose'], topic);
      if (unknown !== null) return unknown;
      const forced = tokens.flags.get('layout')?.at(-1);
      const opts: PageOptions = {
        ...base,
        ...target(tokens),
        dir: single(tokens, 'dir', ROUTES_DIR),
        ...(forced !== undefined ? { layout: forced } : {}),
        server: bool(tokens, 'server'),
        sections: list(tokens, 'sections'),
        test: !bool(tokens, 'skip-test'),
      };
      return { kind: 'page', route: name, opts, flags, ...purposeOf(tokens) };
    }

    case 'layout': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'dir', 'sections', 'no-head', 'no-style', 'skip-test'], topic);
      if (unknown !== null) return unknown;
      const opts: LayoutOptions = {
        ...base,
        ...target(tokens),
        dir: single(tokens, 'dir', LAYOUTS_DIR),
        sections: list(tokens, 'sections') ?? [],
        head: !bool(tokens, 'no-head'),
        test: !bool(tokens, 'skip-test'),
        style: !bool(tokens, 'no-style'),
      };
      return { kind: 'layout', name, opts, flags };
    }

    case 'spec': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project'], topic);
      if (unknown !== null) return unknown;
      return { kind: 'spec', name, opts: { ...base, ...target(tokens) }, flags };
    }

    case 'flow': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project'], topic);
      if (unknown !== null) return unknown;
      return { kind: 'flow', name, opts: { ...base, ...target(tokens) }, flags };
    }

    case 'api': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project'], topic);
      if (unknown !== null) return unknown;
      return { kind: 'api', piece: name, opts: { ...base, ...target(tokens) }, flags };
    }

    case 'snippet': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'dir', 'skip-test'], topic);
      if (unknown !== null) return unknown;
      // `g snippet <file> <name>`: what the other generators call the name is the file here.
      const snippet = rest[2];
      if (snippet === undefined) return fail({ problem: 'generate-needs-name', type }, topic, `e.g. fudic g snippet ${name} productCard`);
      const opts: SnippetOptions = { ...base, ...target(tokens), file: name, dir: single(tokens, 'dir', SNIPPETS_DIR), test: !bool(tokens, 'skip-test') };
      return { kind: 'snippet', name: snippet, opts, flags };
    }

    case 'term': {
      const unknown = unknownFlag(tokens, [...GLOBAL, 'project', 'param'], topic);
      if (unknown !== null) return unknown;
      // `g term <kind> <name>`: what the other generators call the name is the kind here.
      const term = rest[2];
      if (term === undefined) return fail({ problem: 'generate-needs-name', type }, topic, `e.g. fudic g term ${name} cart-has`);
      const opts: TermOptions = { ...base, ...target(tokens), block: name, params: tokens.flags.get('param') ?? [] };
      return { kind: 'term', name: term, opts, flags };
    }
  }
}
