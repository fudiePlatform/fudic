/**
 * The only file that drives Playwright. It adapts the real browser to the dozen calls the
 * workbench makes (`BrowserLike`, `PageLike`, `LocatorLike`), so everything else is written —
 * and can be checked — against those. The page underneath goes, untouched, to the extensions.
 *
 * Code that runs IN the page travels as source text (`PageScript`): it is the page's code, not
 * this process's, and a function literal here would be a Node function nobody calls.
 */

import { FUD0975 } from '@fudic/diagnostics';
import { chromium, firefox, webkit, type Browser, type BrowserContext, type Frame, type Locator, type Page, type Request } from 'playwright-core';
import type { Viewport } from './protocol.js';
import type { WorkbenchFailure } from './types.js';

/** A browser the criteria can run in: the system's Chrome or Edge, or one Playwright downloads. */
export type BrowserName = 'chrome' | 'msedge' | 'chromium' | 'firefox' | 'webkit';

/** What `--browser` takes: a name, or `auto`. */
export type BrowserChoice = BrowserName | 'auto';

export const BROWSER_CHOICES: readonly BrowserChoice[] = ['auto', 'chrome', 'msedge', 'chromium', 'firefox', 'webkit'];

/** `auto`, in order: the two a machine usually has, then the one Playwright can download. */
const AUTO: readonly BrowserName[] = ['chrome', 'msedge', 'chromium'];

/** Every call of a term's `ctx` gives up after this long. */
export const CALL_TIMEOUT = 5000;

/**
 * Loading a criterion's page gives up after this long. It is not a term's call: the first pages
 * of a cold Vite compile in parallel, under whatever else the machine is doing, and a criterion
 * that errors because the server was busy says nothing about the component.
 */
export const LOAD_TIMEOUT = 30_000;

/** Playwright's own default, written down: the shell says it, and a shot is measured in it. */
export const VIEWPORT: Viewport = { width: 1280, height: 720, scale: 1 };

/** The source of a function, run in the page: `(arg) => …`, or `(element, arg) => …` on a locator. */
export type PageScript = string;

export interface LocatorLike {
  /** Its box in the page, in pixels; null when it is not rendered or not there, at once. */
  box(): Promise<{ readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null>;
  evaluate<R>(script: PageScript, arg?: unknown): Promise<R>;
  /** A PNG of the element as the page shows it. */
  screenshot(): Promise<Buffer>;
}

export interface PageLike {
  /** The Playwright page underneath: what the extensions and the terms receive. */
  readonly page: Page;
  /** One of the terms' locators, as the workbench reads it. */
  adopt(locator: Locator): LocatorLike;
  /**
   * Navigates and waits for `load`, or only for the response with `commit` (a document that
   * waits on the criterion's clock never loads on its own); the HTTP status, or null without one.
   */
  goto(url: string, until?: 'load' | 'commit'): Promise<number | null>;
  /** An element by CSS selector: the mounted component. */
  locate(css: string): LocatorLike;
  evaluate<R>(script: PageScript, arg?: unknown): Promise<R>;
  /** Resolves when `script(arg)` is truthy in the page, within `timeout` ms (a term's call by default). */
  waitFor(script: PageScript, arg: unknown, timeout?: number): Promise<void>;
  /** Source run in every document of this page before its own scripts. */
  addInitScript(source: string): Promise<void>;
  /** Answers by nobody the WebSockets whose URL matches. */
  silenceWebSockets(matches: (url: URL) => boolean): Promise<void>;
  onPageError(listener: (message: string) => void): void;
  /** A cookie in this page's own context, for `url` (SDD-82 §4.2). */
  addCookie(name: string, value: string, url: string): Promise<void>;
  /**
   * The requests of this page's context still on their way — of its documents and of its Service
   * Worker — as `GET /path`. An `EventSource` or a WebSocket is never on its way (SDD-82 §4.5).
   */
  pending(): readonly string[];
  /**
   * The last response of a main-frame navigation — served by the server or by the Service
   * Worker — with its headers in lower case; null when the last navigation got none.
   */
  document(): { readonly status: number; readonly headers: Readonly<Record<string, string>> } | null;
  /** How many requests this page's context has sent so far: streams too, they went out. */
  requests(): number;
  /** The names of the files this page downloaded so far, in order. */
  downloads(): readonly string[];
  close(): Promise<void>;
}

export interface BrowserLike {
  /** Which browser it is: the shell and the binary say it. */
  readonly name: BrowserName;
  /** The size every page opens at: fixed, so a shot means the same on every machine. */
  readonly viewport: Viewport;
  newPage(): Promise<PageLike>;
  close(): Promise<void>;
}

/** What `launchBrowser` needs of one of Playwright's browser types. */
export interface Launcher {
  launch(options: { readonly channel?: string; readonly headless: boolean }): Promise<Browser>;
}

/** Playwright's three browser types; injected for the failure paths. */
export interface Launchers {
  readonly chromium: Launcher;
  readonly firefox: Launcher;
  readonly webkit: Launcher;
}

const PLAYWRIGHT: Launchers = { chromium, firefox, webkit };

/** How each name launches: a browser type, and a channel for the system's own. */
function launchOf(name: BrowserName, launchers: Launchers): () => Promise<Browser> {
  if (name === 'chrome' || name === 'msedge') return () => launchers.chromium.launch({ channel: name, headless: true });
  return () => launchers[name].launch({ headless: true });
}

/** The command that downloads what Playwright can download: the asked one, or its Chromium. */
export function installCommand(choice: BrowserChoice): string {
  const name = choice === 'firefox' || choice === 'webkit' ? choice : 'chromium';
  return `npx playwright-core install ${name}`;
}

/** A browser without a window: the first of `auto` that starts, or exactly the one asked for. */
export async function launchBrowser(
  choice: BrowserChoice = 'auto',
  launchers: Launchers = PLAYWRIGHT,
): Promise<BrowserLike | WorkbenchFailure> {
  const tried = choice === 'auto' ? AUTO : [choice];
  let reason = '';
  for (const name of tried) {
    try {
      const launch = launchOf(name, launchers);
      return adaptBrowser(name, await launch(), launch);
    } catch (error) {
      reason = `${name}: ${firstLine(error)}`;
    }
  }
  return { diagnostic: FUD0975({ tried, reason, install: installCommand(choice) }) };
}

export function firstLine(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split('\n')[0]!;
}

/** Pages kept open in advance: as many as criteria run at once by default. */
export const SPARE_PAGES = 2;

/**
 * Every criterion gets a page in a context of its own, so none inherits another's state. Opening
 * one costs a few hundred milliseconds, and several at once cost more each: so they are opened in
 * advance — at launch and whenever no criterion is running — and a run takes ones already open.
 *
 * Firefox has one pointer for all its pages: with two criteria at once, one takes it out of the other
 * in the middle of a drag. There each page has a browser of its own, that the next one takes over.
 */
function adaptBrowser(name: BrowserName, first: Browser, launch: () => Promise<Browser>): BrowserLike {
  const free = [first];
  const all = [Promise.resolve(first)];
  const browserOf = async (): Promise<Browser> => {
    if (name !== 'firefox') return first;
    const idle = free.pop();
    if (idle !== undefined) return idle;
    const own = launch();
    all.push(own);
    return own;
  };
  const open = async (): Promise<Page> => {
    const browser = await browserOf();
    const context = await browser.newContext({
      viewport: { width: VIEWPORT.width, height: VIEWPORT.height },
      deviceScaleFactor: VIEWPORT.scale,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(CALL_TIMEOUT);
    page.setDefaultNavigationTimeout(LOAD_TIMEOUT);
    return page;
  };
  // A spare that could not open (the browser is closing) is undefined: whoever takes it opens one.
  const spare: Promise<Page | undefined>[] = [];
  let inUse = 0;
  const refill = (): void => {
    while (spare.length < SPARE_PAGES) spare.push(open().catch(() => undefined));
  };
  refill();
  return {
    name,
    viewport: VIEWPORT,
    async newPage() {
      inUse++;
      // Opening the next ones while criteria run would slow them: it waits for the run to end.
      const done = (): void => {
        if (--inUse === 0) refill();
      };
      let page: Page;
      try {
        page = (await spare.shift()) ?? (await open());
      } catch (error) {
        done();
        throw error;
      }
      return adaptPage(page, () => {
        if (name === 'firefox') free.push(page.context().browser()!);
        done();
      });
    },
    async close() {
      // One that never started has nothing to close.
      await Promise.all(all.map((one) => one.then((browser) => browser.close(), () => undefined)));
    },
  };
}

/** A page script as a function Playwright can serialize: built here, run there. */
function inPage(script: PageScript, params: string): () => unknown {
  return new Function(params, `return (${script})(${params});`) as () => unknown;
}

/** What a request is, in a list of what is pending. */
const requestLine = (request: Request): string => `${request.method()} ${new URL(request.url()).pathname}`;

/** Resources that stay open by design: no gesture waits for them to end. */
const STREAMS = new Set(['eventsource', 'websocket']);

/** The frame of a request of a document; null for one of a Service Worker, which has none. */
const frameOf = (request: Request): Frame | null => (request.serviceWorker() === null ? request.frame() : null);

/**
 * The script of a Service Worker, which the browser asks for on its own: to install it, and on each
 * navigation to see whether it is another. The page works without it, and no gesture waits for it;
 * the term `offline`, which does need it, waits by itself.
 */
const isWorkerScript = (request: Request): boolean => request.serviceWorker()?.url() === request.url();

/**
 * The requests of a context on their way, kept from now on.
 *
 * A document left half loaded (a `go` while it still loads its modules) never says how its
 * requests ended: the browser drops them with no `requestfailed`, even those it asked while the
 * next navigation was on its way. So when a frame's navigation answers, everything else that
 * frame asked is over: the new document has asked nothing yet.
 */
export function inFlight(context: Pick<BrowserContext, 'on'>): () => readonly string[] {
  const open = new Set<Request>();
  context.on('request', (request) => {
    if (!STREAMS.has(request.resourceType()) && !isWorkerScript(request)) open.add(request);
  });
  const done = (request: Request): void => void open.delete(request);
  context.on('requestfinished', done);
  context.on('requestfailed', done);
  // A worker that goes away says nothing more of what it asked either.
  context.on('serviceworker', (worker) => {
    worker.on('close', () => {
      for (const request of open) if (request.serviceWorker() === worker) open.delete(request);
    });
  });
  context.on('response', (response) => {
    const navigation = response.request();
    const frame = frameOf(navigation);
    if (frame === null || !navigation.isNavigationRequest()) return;
    for (const request of open) if (request !== navigation && frameOf(request) === frame) open.delete(request);
  });
  return () => [...open].map(requestLine);
}

/** What a page reports of its documents, its requests and its downloads, kept from now on. */
export function pageRecord(page: Pick<Page, 'on' | 'mainFrame'> & { context(): Pick<BrowserContext, 'on'> }): Pick<PageLike, 'document' | 'requests' | 'downloads'> {
  let last: ReturnType<PageLike['document']> = null;
  let sent = 0;
  const downloads: string[] = [];
  const mainNavigation = (request: Request): boolean => request.isNavigationRequest() && request.frame() === page.mainFrame();
  page.on('response', (response) => {
    if (mainNavigation(response.request())) last = { status: response.status(), headers: response.headers() };
  });
  // A navigation without a response (no network) leaves no response of a document behind.
  page.on('requestfailed', (request) => {
    if (mainNavigation(request)) last = null;
  });
  page.on('download', (download) => void downloads.push(download.suggestedFilename()));
  page.context().on('request', () => void sent++);
  return { document: () => last, requests: () => sent, downloads: () => downloads };
}

function adaptPage(page: Page, closed: () => void): PageLike {
  let closing: Promise<void> | undefined;
  const pending = inFlight(page.context());
  const record = pageRecord(page);
  return {
    page,
    adopt: adaptLocator,
    async goto(url, until = 'load') {
      const response = await page.goto(url, { waitUntil: until });
      return response?.status() ?? null;
    },
    locate(css) {
      return adaptLocator(page.locator(css));
    },
    evaluate: (script, arg) => page.evaluate(inPage(script, 'arg') as never, arg),
    async waitFor(script, arg, timeout = CALL_TIMEOUT) {
      await page.waitForFunction(inPage(script, 'arg') as never, arg, { timeout });
    },
    async addInitScript(source) {
      await page.addInitScript(source);
    },
    silenceWebSockets: (matches) => page.routeWebSocket(matches, () => undefined),
    onPageError(listener) {
      page.on('pageerror', (error) => listener(firstLine(error)));
    },
    addCookie: (name, value, url) => page.context().addCookies([{ name, value, url }]),
    pending,
    ...record,
    // Closed once, whoever asks first (a cancel and the engine's `finally` both do): the context
    // goes with the page.
    close: () =>
      (closing ??= page
        .context()
        .close()
        .finally(closed)),
  };
}

function adaptLocator(locator: Locator): LocatorLike {
  return {
    // `boundingBox` waits for an element that is not there, and a criterion may have moved it elsewhere (into a
    // form, for one): each of those would end with the whole time of a call gone.
    box: async () => ((await locator.count()) === 0 ? null : locator.boundingBox()),
    evaluate: (script, arg) => locator.evaluate(inPage(script, 'element, arg') as never, arg),
    // A shot is no term's call: it waits for the host to be stable, which on a busy machine takes
    // what loading the page takes, and a look or a criterion without its shot says nothing.
    screenshot: () => locator.screenshot({ animations: 'disabled', timeout: LOAD_TIMEOUT }),
  };
}
