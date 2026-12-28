/**
 * The server, assembled (SDD-24 §3.2, §4.5, §4.6).
 *
 * Everything before this file is a piece; this is where they become a process. Volar owns the
 * request routing, the TypeScript project and the document store; what is decided here is which
 * services run, what the workspace index is built from, when it is invalidated, and what the
 * client is told the server can do.
 *
 * The pieces Volar needs are injectable so the wiring itself can be tested in process. The
 * defaults are the real ones — a test that never exercises them is a test of something else.
 */

import {
  createServer as createVolarServer,
  createSimpleProject,
  createTypeScriptProject,
  type Connection,
  type InitializeParams,
  type InitializeResult,
  type LanguageServerProject,
} from '@volar/language-server/node.js';
import type { LanguageServicePlugin } from '@volar/language-service';
import type { SpecFs } from '@fudic/spec';
import { CONFIG_FILE, CSP_NEEDS_FILE } from '@fudic/config';
import { create as createTypeScriptServices } from 'volar-service-typescript';
import { silenceLibraryFiles } from './services/read-only.js';
import { quietAfterShutdown } from './services/shutdown.js';
import { create as createHtmlService } from 'volar-service-html';
import { create as createCssService } from 'volar-service-css';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import { URI } from 'vscode-uri';
import { SERVER_CAPABILITIES } from './capabilities.js';
import { iconFsOf, IconRegistry, mountGlobals, mountWorkspaceFuds, nodeFileSystem, toPosix } from '@fudic/typecheck';
import { DocumentCache, type CachedDocument } from './document-cache.js';
import { API_EXTENSION, type Side } from '@fudic/api';
import { nodeApiFs, type ApiFs } from './fudapi/fs.js';
import { ApiHost } from './fudapi/host.js';
import { API_MODULE_REQUEST, API_REGENERATE_REQUEST, API_TYPES_REQUEST, ApiGenerated } from './fudapi/generated.js';
import { ImplementationIndex } from './fudapi/implementations.js';
import { definitionsWithoutPreview } from './services/no-preview.js';
import { actionsInOrder } from './services/action-order.js';
import { createFudapiLanguagePlugin } from './fudapi/language-plugin.js';
import { createFudapiService } from './fudapi/service.js';
import { createConfigFileService } from './services/config-file.js';
import { createHeadersService } from './headers/service.js';
import { mountApiTypes } from './fudapi/types-mount.js';
import { createFudspecLanguagePlugin } from './fudspec/language-plugin.js';
import { SpecHost } from './fudspec/host.js';
import { nodeSpecFs } from './fudspec/node-spec-fs.js';
import { createFudspecService } from './fudspec/service.js';
import { createFudicLanguagePlugin } from './language-plugin.js';
import { resolveOptions } from './options.js';
import { ProjectConfigs } from './project-config.js';
import {
  AUTO_CLOSE_TAG_REQUEST,
  autoCloseTagPayload,
  COMPONENT_REGISTRY_REQUEST,
  componentRegistryPayload,
  VIRTUAL_FILES_REQUEST,
  virtualFilesPayload,
} from './requests.js';
import { createFudicService, createFudicTagService } from './services/plugin.js';
import { workspaceIcons } from './services/icons.js';
import { createFudicTokenService, TokenCache, withoutTokenEchoes } from './services/tokens.js';
import { createGuideExtractService } from './services/guide-actions.js';
import { embeddedOnly } from './services/embedded-css.js';
import { silenceOwnedPositions } from './services/owned.js';
import { redirectServerDefinitions } from './services/server-definition.js';
import { filterTypeScriptCompletions } from './services/ts-completion.js';
import { silenceEchoes } from './services/one-voice.js';
import { RequestStats } from './stats.js';
import { hasTypeScript, loadTypeScript } from './tsdk.js';
import type { FileSystemScanner, Logger } from './types.js';
import { pathToUri, uriToPath } from './uri.js';
import { Translations } from './translations.js';
import { WorkspaceIndex } from './workspace-index.js';

/** The slice of Volar's server this file drives. Narrow on purpose: a fake of it is three lines. */
export interface VolarServer {
  initialize(
    params: InitializeParams,
    project: LanguageServerProject,
    plugins: LanguageServicePlugin[],
  ): InitializeResult;
  initialized(): void;
  shutdown(): void;
  documents: { get(uri: URI): TextDocument | undefined };
  /**
   * Asks every open document for its diagnostics again. Optional because only the `.fudspec`
   * service needs it: a term module changing on disk is not a document the editor has open.
   */
  languageFeatures?: { requestRefresh(clearDiagnostics: boolean): Promise<void> };
}

/** What the server is built out of. Every one has a real default. */
export interface FudicServerDeps {
  createServer(connection: Connection): VolarServer;
  loadTypeScript: typeof loadTypeScript;
  fileSystem: FileSystemScanner;
  /** Volar's TypeScript project factory. Injected so the `setup` hook can be driven in a test. */
  createTypeScriptProject: typeof createTypeScriptProject;
  createSimpleProject: typeof createSimpleProject;
  /** The disk the `.fudspec` validator reads term modules and fixtures from (SDD-52). */
  specFs: SpecFs;
  /**
   * The framework's `terms/` folder of a project, the second layer of a `.fudspec` vocabulary;
   * by default the `@fudic/terms` the project installed.
   */
  frameworkTerms?: (folder: string) => string | undefined;
  /** The disk the `.fudapi` host reads contracts and `package.json` from (SDD-60). */
  apiFs: ApiFs;
}

/** The state a running server holds. Exposed so the acceptance tests can look at it. */
export interface FudicServer {
  readonly index: WorkspaceIndex;
  readonly cache: DocumentCache;
  readonly stats: RequestStats;
  readonly configs: ProjectConfigs;
  /** What a `.fudspec` is validated against (SDD-52). */
  readonly specs: SpecHost;
  /** What a `.fudapi` is validated against (SDD-60). */
  readonly apis: ApiHost;
  /** Who implements each declaration of a `.fudapi` (SDD-75). */
  readonly implementations: ImplementationIndex;
  /** The catalogs a hover over a message reads (SDD-58). */
  readonly translations: Translations;
}

const DEFAULTS: FudicServerDeps = {
  createServer: createVolarServer,
  loadTypeScript,
  fileSystem: nodeFileSystem(),
  createTypeScriptProject,
  createSimpleProject,
  specFs: nodeSpecFs(),
  apiFs: nodeApiFs(),
};

/**
 * The trace channel of §5: everything swallowed ends up in the client's log.
 *
 * A write to it may fail, and the failure is not the server's business: a TypeScript project
 * finishes loading after the editor disconnected, the channel is gone, and the message it wanted
 * to log takes the process down with it. §5 says a request never throws; the log even less so.
 */
function loggerFor(connection: Connection): Logger {
  const write = (channel: (message: string) => void, message: string): void => {
    try {
      channel(message);
    } catch {
      // Nowhere left to report to — reporting THAT is what would be absurd.
    }
  };

  return {
    info: (message) => write((text) => connection.console.log(text), message),
    error: (message, cause) =>
      write(
        (text) => connection.console.error(text),
        cause === undefined ? message : `${message}: ${String(cause)}`,
      ),
  };
}

/** The folders this server was opened on, as paths. */
function rootsOf(params: InitializeParams): readonly string[] {
  const folders = params.workspaceFolders?.map((folder) => uriToPath(URI.parse(folder.uri))) ?? [];
  if (folders.length > 0) return folders;
  // A client that only sent `rootUri` (or nothing) is still a workspace of one folder.
  return params.rootUri === null || params.rootUri === undefined
    ? []
    : [uriToPath(URI.parse(params.rootUri))];
}

/** Wire a connection into a fudic language server. */
export function createFudicServer(
  connection: Connection,
  overrides: Partial<FudicServerDeps> = {},
): FudicServer {
  const deps: FudicServerDeps = { ...DEFAULTS, ...overrides };
  const index = new WorkspaceIndex(deps.fileSystem);
  const configs = new ProjectConfigs(deps.fileSystem);
  const translations = new Translations(deps.fileSystem);
  const tokens = new TokenCache(deps.fileSystem);
  /** The icons of each package: the type `Icon`, and what a `.fud` may use. */
  const icons = new IconRegistry(iconFsOf(deps.fileSystem));
  const iconNames = (path: string): readonly string[] | undefined => icons.namesFor(path, configs.projectFor(path)?.root);
  const cache = new DocumentCache(index);
  const stats = new RequestStats();
  const logger = loggerFor(connection);
  const server = deps.createServer(connection);
  let workspaceRoots: readonly string[] = [];
  const apis = new ApiHost({
    fs: deps.apiFs,
    roots: () => workspaceRoots,
    // A `.fudapi` being edited speaks with its unsaved text to the ones that use it.
    open: (path) => server.documents.get(pathToUri(path))?.getText(),
  });
  const specs = new SpecHost({
    index,
    fs: deps.specFs,
    roots: () => workspaceRoots,
    ...(deps.frameworkTerms !== undefined ? { frameworkTerms: deps.frameworkTerms } : {}),
    // What a page or a flow can call, and what a new fixture holds: the `.fudapi` as the editor has them.
    api: apis,
  });
  const implementations = new ImplementationIndex(deps.apiFs);
  const generated = new ApiGenerated(apis);

  /** The parse behind a URI: the open document if there is one, the disk otherwise. */
  const documentOf = (raw: string): CachedDocument | undefined => {
    const uri = URI.parse(raw);
    const path = uriToPath(uri);
    const open = server.documents.get(uri);
    if (open !== undefined) return cache.get(path, open.version, open.getText());

    const source = deps.fileSystem.readFile(path);
    // Version 0: a file read from disk has no editor version, and it is not being edited.
    return source === undefined ? undefined : cache.get(path, 0, source);
  };

  connection.onInitialize((params) => {
    const options = resolveOptions(params.initializationOptions);
    const roots = rootsOf(params);
    workspaceRoots = roots;
    for (const root of roots) {
      index.scan(root);
      // Who each folder is (SDD-41). One per workspace folder, and the editor uses it for
      // exactly one thing: the tag the `component` skeleton proposes.
      configs.scan(root);
    }

    const typescript = deps.loadTypeScript(options.tsdk, params.locale, logger);
    // The `.fudspec` plugin sits next to the `.fud` one and shares nothing with it (SDD-52).
    // So does the `.fudapi` one (SDD-60).
    const languagePlugins = [createFudicLanguagePlugin(cache), createFudspecLanguagePlugin(), createFudapiLanguagePlugin()];
    // Whether the decorator below will be mounted. The service needs to know: at a binding
    // value and at a `@` in markup both of them can produce the template's scope, and with
    // both speaking the developer sees every name twice.
    const withTypeScript = hasTypeScript(typescript);
    const plugins: LanguageServicePlugin[] = [
      // Ours goes first: where two services answer the same position — an `href`, a
      // `@section `, a `class:` — §4.1 gives this one the answer, and Volar asks them in order.
      createFudicService({ index, stats, typescript: withTypeScript, configs, translations, apis, iconNames, fs: deps.fileSystem }),
      // The whole `.fud` is the HTML document: its markup is HTML with `@` in it, and the
      // native tags and attributes have to come from somewhere (§4.1, §6.4).
      //
      // Wrapped, because the root is the LAST document Volar walks and an empty list from
      // TypeScript does not claim a position: without this, HTML's vocabulary filled every
      // silence the projection left — which is what a `.` on a component actually offered
      // (BUG-23, TODO 1).
      silenceOwnedPositions(createHtmlService({ documentSelector: ['fud'] }), (path) =>
        configs.guidePiecesFor(path),
      ),
      // Inside a `.fud` only: a plain `.css` is open here for its tokens, and there the editor
      // already has a CSS service of its own.
      // And without repeating the tokens the service below answers for, with their value.
      withoutTokenEchoes(embeddedOnly(createCssService()), tokens),
      // The tokens of the project and its libraries, wherever CSS is written (SDD-63 §3.5).
      createFudicTokenService(tokens),
      // In a file of the style guide: extract it into the project (SDD-89 §3.9).
      createGuideExtractService(deps.fileSystem),
      // The one position where this server ADDS instead of deciding: after a `<`, the workspace
      // components are a voice next to the native tags rather than in place of them. It is
      // additional, so it neither claims the position nor is silenced by the service above it
      // (BUG-15 §4.6).
      // It also answers inside attribute values, and there the `styles` of the project's
      // fudic.json are what the root template's `shadowrootadoptedstylesheets` chooses from.
      createFudicTagService({ index, stats, configs, apis, iconNames }),
      // Criteria files: a service of their own, which answers only in a `.fudspec` (SDD-52).
      createFudspecService({
        host: specs,
        stats,
        policyFor: (path) => configs.policyFor(path),
        configFileFor: (path) => configs.configFileFor(path),
      }),
      // Contract files: likewise, only in a `.fudapi` (SDD-60).
      createFudapiService({
        host: apis,
        stats,
        implementations,
        generated,
        translations,
        policyFor: (path) => configs.policyFor(path),
        configFileFor: (path) => configs.configFileFor(path),
      }),
      // The three `.headers` of an app: what the build says of them, and what its output needs (SDD-84).
      createHeadersService({
        stats,
        readFile: (path) => deps.fileSystem.readFile(path),
        projectFor: (path) => configs.projectFor(path),
        policyFor: (path) => configs.policyFor(path),
        configFileFor: (path) => configs.configFileFor(path),
      }),
      // A `fudic.json`: what the build says about it, while it is written (SDD-81).
      createConfigFileService({
        stats,
        // And what the project as a whole says of its Baseline, over the program TypeScript holds.
        ...(withTypeScript ? { project: { index, fs: deps.fileSystem, typescript: typescript.typescript } } : {}),
      }),
    ];

    // Nothing speaks over a library's file (SDD-43 §4.4): read-only means every service,
    // not only ours, because a file underlined by TypeScript is underlined all the same.
    const readOnly = (list: LanguageServicePlugin[]): LanguageServicePlugin[] =>
      silenceLibraryFiles(list, index);

    let project: LanguageServerProject;
    if (withTypeScript) {
      // Wrapped, never raw: inside a `.fud` two of TypeScript's own lists are correct
      // TypeScript and wrong answers — the reserved `$` scaffolding, and the global scope
      // it falls back to when a component's contract has no members (BUG-23, TODOs 1, 4).
      plugins.unshift(
        ...silenceEchoes(
          redirectServerDefinitions(filterTypeScriptCompletions(createTypeScriptServices(typescript.typescript), apis, { index, names: iconNames }), apis),
          index,
          (path) => configs.policyFor(path),
          (path) => configs.baselineFor(path),
          (path) => configs.requiresTrustedTypesFor(path),
        ),
      );
      project = deps.createTypeScriptProject(
        typescript.typescript,
        typescript.diagnosticMessages,
        () => ({
          languagePlugins,
          setup({ project: context }) {
            const host = context.typescript?.languageServiceHost;
            if (host === undefined) return;
            const root = roots[0] ?? toPosix(process.cwd());
            const mounted = mountGlobals(host, root, workspaceIcons(index, icons, deps.fileSystem, root));
            logger.info(
              mounted
                ? 'Mounted the fudic ambient declarations in memory'
                : "The project has a fudic-globals.d.ts: overriding it with this server's, which is the one the projection is written against",
            );
            // Without this a component nobody opened is not in the program, so the
            // `import type … from './app-input.fud'` a page projects resolves to nothing and
            // its contract degrades to `any` — no prop checking, no required checking, and a
            // `.` that answers with the global scope (BUG-23).
            const fuds = mountWorkspaceFuds(host, index);
            logger.info(`Added ${fuds} .fud file(s) of the workspace to the TypeScript program`);
            // The types of a saved `.fudapi`, as this server wrote them: the disk Volar cached
            // does not know (SDD-60 §4.9).
            mountApiTypes(host, apis);
          },
        }),
      );
    } else {
      // §6.1: no TypeScript at all. HTML and CSS still work, and the file keeps its colour.
      logger.error('Degraded to HTML and CSS: no TypeScript could be loaded');
      project = deps.createSimpleProject(languagePlugins);
    }

    // And no definition previews: every name already has a hover that says what it is (SDD-75).
    // And the bulbs in the order each plugin wrote them, the repair first (finding 98).
    // And nothing validated after the shutdown, when the projects are gone.
    const result = server.initialize(
      params,
      project,
      quietAfterShutdown(actionsInOrder(definitionsWithoutPreview(readOnly(plugins))), () => stats.closed),
    );
    // §3.2 is a contract with the client, so it is declared rather than inferred from whichever
    // plugins happened to load: with no TypeScript the list must still say what a `.fud` supports.
    //
    // Written INTO Volar's own object, never into a copy. Volar encodes every semantic token
    // against `capabilities.semanticTokensProvider.legend`, read off this very object at request
    // time; a copy told the editor one order of token types while the tokens were numbered in
    // another, and every standard type came out as its neighbour — a variable painted as a
    // parameter, the name of a `@render` as an enum member. Our own `fud…` types lined up only
    // by accident of position.
    Object.assign(result.capabilities, SERVER_CAPABILITIES);
    return result;
  });

  connection.onInitialized(() => {
    server.initialized();
    // The types of every contract, written where they are missing or stale (SDD-60 §4.9).
    for (const project of apis.projects()) apis.generate(project);
  });

  connection.onShutdown(() => {
    // §4.6: no state survives a restart, and there is none on disk to survive.
    cache.clear();
    stats.reset();
    stats.close();
    server.shutdown();
  });

  connection.onDidChangeWatchedFiles(({ changes }) => {
    // Whether an open `.fudspec` may now say something else: a term module, a fixture or a
    // component changed. Asked once for the whole batch.
    let criteria = false;
    // And whether an open `.fudapi` may: another contract, or a dependency of its project.
    let contracts = false;
    // And whether every open file may: a `fudic.json` changed how its project reports each code, or
    // a `.headers` what its project requires.
    let policy = false;
    // The projects whose `.fudapi` changed on disk: saved, created or deleted. Their types follow.
    const generated = new Set<string>();
    for (const change of changes) {
      const path = uriToPath(URI.parse(change.uri));
      if (SpecHost.affects(path)) criteria = true;
      if (ApiHost.affects(path)) contracts = true;
      // A handler written, moved or removed: the lenses over what it implements (SDD-75 §4.2).
      if (ImplementationIndex.affects(path)) {
        implementations.invalidate(path);
        contracts = true;
      }
      if (path.endsWith(API_EXTENSION)) {
        if (change.type === 3) apis.forget(path);
        generated.add(apis.projectOf(path));
        // And the `.fud` that link it: what they get from it is read when they are projected.
        cache.reprojectLinking(path);
      }
      // The same channel that keeps the index current keeps the project current: editing
      // `fudic.json` and saving changes what the next file's snippet proposes, with no
      // restart. A new channel for one file would be a second thing that can fall behind.
      // A catalog, or the `locales` of a `fudic.json`: the next hover over a message reads
      // them again (SDD-58 §4.11).
      translations.invalidate(path);
      // A sheet or a `fudic.json`: the next `var(--` reads the tokens again.
      tokens.invalidate(path);
      // An icon that comes or goes is a name more or less of `Icon`, in every open file.
      icons.invalidate(path);
      if (path.endsWith('.svg')) policy = true;
      // A sheet may be a style guide or one of its pieces: what a component may adopt follows.
      if (path.endsWith('.css')) configs.sheetChanged();
      // A `.headers`, or what the build left of its output's needs: what an open `.headers` says, and
      // whether a `.fud` of the app is held to Trusted Types (SDD-84 §3.8, §4.6).
      if (path.endsWith('.headers') || path.endsWith(`/${CSP_NEEDS_FILE}`)) policy = true;
      if (path.endsWith(`/${CONFIG_FILE}`)) {
        configs.invalidate(path);
        policy = true;
        continue;
      }
      if (!path.endsWith('.fud')) continue;

      // 3 is `FileChangeType.Deleted`. A deletion drops the entry; anything else re-reads it,
      // and per file — never the whole index (§4.5).
      if (change.type === 3) index.remove(path);
      else index.upsert(path);
      cache.invalidate(path);
    }
    if (criteria) specs.invalidate();
    if (contracts) apis.invalidate();
    for (const project of generated) apis.generate(project);
    if (criteria || contracts || policy) void server.languageFeatures?.requestRefresh(false);
  });

  // What a `.fudapi` generates, for the lenses on its line 1 (SDD-75 §3.2).
  connection.onRequest(API_TYPES_REQUEST, ({ uri }: { uri: string }) => ({ path: apis.typesOf(uriToPath(URI.parse(uri))) }));
  connection.onRequest(API_MODULE_REQUEST, ({ uri, side }: { uri: string; side: Side }) => generated.module(uriToPath(URI.parse(uri)), side));
  connection.onRequest(API_REGENERATE_REQUEST, ({ uri }: { uri: string }) => ({ count: apis.regenerate(uriToPath(URI.parse(uri))).length }));

  connection.onRequest(VIRTUAL_FILES_REQUEST, ({ uri }: { uri: string }) => {
    const document = documentOf(uri);
    return document === undefined ? [] : virtualFilesPayload(document);
  });

  connection.onRequest(COMPONENT_REGISTRY_REQUEST, ({ uri }: { uri: string }) => {
    const document = documentOf(uri);
    return document === undefined ? [] : componentRegistryPayload(document, index);
  });

  connection.onRequest(
    AUTO_CLOSE_TAG_REQUEST,
    ({ uri, offset }: { uri: string; offset: number }) => {
      const document = documentOf(uri);
      return document === undefined ? '' : autoCloseTagPayload(document, offset);
    },
  );

  return { index, cache, stats, configs, specs, apis, implementations, translations };
}
