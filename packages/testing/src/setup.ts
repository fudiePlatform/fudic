/**
 * What the `fudic` environment installs in every test file, before its first test: the
 * recorder of shadow-root options (§4.4), the in-place upgrade happy-dom lacks, the harness's
 * `fetch` (§4.6), the matchers of `@testing-library/jest-dom` (§3.3) and the `afterEach` that
 * isolates one test from the next (§4.8).
 */

import '@testing-library/jest-dom/vitest';
import { askRemoteRulesHere } from '@fudic/forms/contract';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { serverRoot } from './api.js';
import { cleanup, onCleanup } from './cleanup.js';
import { closeClientGraphs } from './client-graph.js';
import { BASE_URL, RENEW_WINDOW, SERVER_LOAD_TIMEOUT } from './constants.js';
import { blankPage } from './document.js';
import { watchForms } from './forms.js';
import { answerWith, forgetCookies, installFetch } from './fetch.js';
import { installInternals } from './internals.js';
import { controlWith } from './sw.js';
import { registerMatchers } from './matchers.js';
import { serveOverrides } from './providers.js';
import { forgetShadowInits, recordShadowInits } from './shadow.js';
import { upgradeInPlaceOnDefine } from './upgrade.js';

recordShadowInits();
// Before the test file imports its forms: a `runs remote` rule validates while the user types and
// on submit, in memory, as the browser asks it (hallazgo 104).
askRemoteRulesHere();
installInternals();
upgradeInPlaceOnDefine();
installFetch();
registerMatchers();
watchForms();

onCleanup(() => {
  blankPage();
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(BASE_URL);
  forgetShadowInits();
  answerWith(undefined);
  forgetCookies();
  controlWith(false);
  serveOverrides([]);
});
// The implementations of the app — its handlers, and the rules of its forms — before the first test
// (SDD-66): a test of a form validates without visiting a page, and nothing else would load them.
// The first file of a worker compiles them cold, through the plugin: on a loaded machine (a CI, a
// suite that runs many projects at once) that alone passes Vitest's default of 10 s for a hook, and
// the file fails before any test of it runs. It gets a limit of its own.
beforeAll(async () => {
  await serverRoot();
  // A rule the server runs, a `runs remote` one among them, validates in memory as the browser's
  // question would (hallazgo 104): `$validate({ server: true })` runs it through its chain, with
  // the runner the server installs before it validates a submit.
  (await import('@fudic/http/contract/server')).ruleChains();
}, SERVER_LOAD_TIMEOUT);
afterEach(cleanup);
afterAll(closeClientGraphs);
// The next file starts from fresh modules and a fresh window (BUG-51). A worker runs many files
// — that is what makes a run fast: the compiler and the plugin load once per worker, not once
// per file — so the app's own modules, and the window with the tags they defined, are what
// would carry state from one file into the next. Both are dropped here, at the END of a file,
// so this file's setup and its tests share one instance of each.
afterAll(async () => {
  vi.resetModules();
  await (globalThis as unknown as Record<symbol, () => Promise<void>>)[RENEW_WINDOW]!();
});
