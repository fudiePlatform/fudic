// Opens `url` in a headless browser and says whether the page loaded without a certificate
// error (SDD-90 §4.2.1): exit 0 when it did, 1 when it did not. No dependency: Chrome through
// `--dump-dom`, Firefox through WebDriver BiDi on its own WebSocket.
//
//   node browser.mjs chrome  <binary> <url>
//   node browser.mjs firefox <binary> <url> [<profile dir>]
//
// The Firefox profile is the one `fudic cert --trust` wrote into (Linux, NSS); without one, a new
// one, which on Windows and macOS reads the system's store.

import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [kind, binary, url, profile] = process.argv.slice(2);
if (!kind || !binary || !url) {
  console.error('usage: node browser.mjs chrome|firefox <binary> <url> [<profile dir>]');
  process.exit(2);
}

const fail = (why) => {
  console.error(`${kind}: ${url} did not load: ${why}`);
  process.exit(1);
};
const pass = () => {
  console.log(`${kind}: ${url} loaded with no certificate error`);
  process.exit(0);
};
setTimeout(() => fail('timed out'), 60_000).unref();

if (kind === 'chrome') {
  const dataDir = mkdtempSync(join(tmpdir(), 'chrome-'));
  const chrome = spawn(binary, ['--headless', '--no-sandbox', '--disable-gpu', '--no-first-run', `--user-data-dir=${dataDir}`, '--dump-dom', url]);
  let dom = '';
  chrome.stdout.on('data', (chunk) => (dom += chunk));
  chrome.on('close', () => {
    if (/ERR_CERT|ERR_SSL|neterror/u.test(dom) || !/<html/iu.test(dom)) fail(dom.slice(0, 300) || 'an empty page');
    pass();
  });
} else if (kind === 'firefox') {
  const port = 9222 + Math.floor(Math.random() * 500);
  const dir = profile ?? mkdtempSync(join(tmpdir(), 'firefox-'));
  const firefox = spawn(binary, ['--headless', '--no-remote', '--profile', dir, `--remote-debugging-port=${port}`, 'about:blank']);
  const stop = (then) => {
    firefox.kill();
    then();
  };
  let said = '';
  firefox.stderr.on('data', (chunk) => {
    said += chunk;
    if (said.includes('WebDriver BiDi listening')) {
      said = '';
      check().then(
        (problem) => stop(() => (problem === undefined ? pass() : fail(problem))),
        (error) => stop(() => fail(error.message)),
      );
    }
  });

  async function check() {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/session`);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error('BiDi did not connect'));
    });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (event) => {
      const message = JSON.parse(String(event.data));
      const waiting = pending.get(message.id);
      if (waiting === undefined) return;
      pending.delete(message.id);
      if (message.type === 'error') waiting.reject(new Error(`${message.error}: ${message.message}`));
      else waiting.resolve(message.result);
    };
    const send = (method, params) =>
      new Promise((resolve, reject) => {
        id += 1;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    await send('session.new', { capabilities: {} });
    const tree = await send('browsingContext.getTree', {});
    const context = tree.contexts[0].context;
    try {
      await send('browsingContext.navigate', { context, url, wait: 'complete' });
    } catch (error) {
      // A certificate error is a navigation that fails, or one that lands on Firefox's error page.
      return error.message;
    }
    const where = await send('script.evaluate', { expression: 'document.documentURI', target: { context }, awaitPromise: false });
    const uri = where.result.value;
    return uri.startsWith('about:') ? `it showed ${uri}` : undefined;
  }
} else {
  fail(`unknown browser ${kind}`);
}
