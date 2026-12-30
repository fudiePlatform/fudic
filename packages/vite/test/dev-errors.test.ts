/**
 * Findings 73 and 85 — the errors of a page in `vite dev`. A page that failed while it rendered
 * said nothing in the terminal and lost its overlay (sent before the page's client connected); a
 * compile error came with this plugin's own frames, and once per voice that heard it.
 */

import { describe, expect, it, vi } from 'vitest';
import type { ViteDevServer } from 'vite';
import { oneVoice, overlayHtml, refused, toOverlay, toTerminal } from '../src/dev-errors.js';
import type { LiveCheck } from '../src/dev-typecheck.js';

function devServer(base = '/') {
  const error = vi.fn();
  const send = vi.fn();
  const server = {
    config: { base, logger: { error } },
    ws: { send },
    ssrFixStacktrace: vi.fn(),
  } as unknown as ViteDevServer;
  return { server, error, send };
}

/** An error as `BuildReporter` throws it: its diagnostics on `fudic`. */
function compileError(code = 'FUD0680', message = 'Nothing registers `Cart`', file: string | null = 'src/x.fud'): Error {
  return Object.assign(new Error(`${code}: ${message}`), {
    fudic: { diagnostics: [{ code, severity: 'error', message, file, line: 1, column: 1 }] },
  });
}

const checked = (problems: readonly { code: string; message: string; file: string }[]): LiveCheck => ({
  current: () => Promise.resolve({ problems: problems.map((p) => ({ ...p, span: { start: 0, end: 1 }, severity: 'error' as const })), project: [], inputs: [] }),
  blocking: () => Promise.resolve(undefined),
  changed: () => undefined,
  dispose: () => undefined,
});

describe('toTerminal: what the preview writes (finding 78)', () => {
  it('the stack of an error, its message when it has none, and anything else as text', () => {
    const error = vi.fn();
    const say = toTerminal({ error });
    const thrown = new Error('cannot reach db');
    say(thrown);
    const bare = new Error('no stack');
    delete (bare as { stack?: string }).stack;
    say(bare);
    say('a string');
    expect(error.mock.calls).toEqual([
      [thrown.stack, { timestamp: true }],
      ['no stack', { timestamp: true }],
      ['a string', { timestamp: true }],
    ]);
  });
});

describe('toOverlay: the overlay and the terminal (finding 73)', () => {
  it('an error of the render goes to both, with its stack', () => {
    const { server, error, send } = devServer();
    const failed = new Error('cannot reach db');
    toOverlay(server, failed);
    expect(error).toHaveBeenCalledWith(failed.stack, { timestamp: true });
    expect(send).toHaveBeenCalledWith({ type: 'error', err: { message: 'cannot reach db', stack: failed.stack } });
  });

  it('a value that is not an Error is its text, and with no stack the message is what is written', () => {
    const { server, error, send } = devServer();
    toOverlay(server, 'plain');
    expect(error).toHaveBeenCalledWith('plain', { timestamp: true });
    expect(send).toHaveBeenCalledWith({ type: 'error', err: { message: 'plain', stack: '' } });
  });

  it('a compile error goes to the overlay without frames, and not to the terminal: Vite wrote it', () => {
    const { server, error, send } = devServer();
    toOverlay(server, compileError());
    expect(error).not.toHaveBeenCalled();
    expect(send.mock.calls[0]![0].err.stack).toBe('');
  });
});

describe('the overlay inside the page (finding 73)', () => {
  it('imports Vite`s client under the base, with `<` escaped', () => {
    const html = overlayHtml(devServer('/app').server, new Error('a </script> b'));
    expect(html).toContain('import { ErrorOverlay } from "/app/@vite/client"');
    expect(html).toContain('a \\u003c/script> b');
    expect(html).not.toContain('a </script>');
    expect(overlayHtml(devServer('/').server, 'x')).toContain('from "/@vite/client"');
  });

  it('a compile error shows its message without frames', () => {
    const html = overlayHtml(devServer().server, compileError());
    expect(html).toContain('new ErrorOverlay({"message":"FUD0680: Nothing registers `Cart`","stack":""})');
  });

  it('a server with no base takes the root`s', () => {
    const { server } = devServer();
    delete (server.config as { base?: string }).base;
    expect(overlayHtml(server, 'x')).toContain('from "/@vite/client"');
  });
});

describe('oneVoice: a compile error is written once (finding 85)', () => {
  it('not when the live check said it, yes when it did not', async () => {
    const { server, error } = devServer();
    const write = error;
    oneVoice(server, checked([{ code: 'FUD0680', message: 'Nothing registers `Cart`', file: '/p/src/x.fud' }]));
    server.config.logger.error('vite says FUD0680', { error: compileError() });
    server.config.logger.error('vite says FUD0999', { error: compileError('FUD0999', 'other') });
    server.config.logger.error('vite says a file-less one', { error: compileError('FUD0680', 'Nothing registers `Cart`', null) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(write.mock.calls.map((c) => c[0])).toEqual(['vite says FUD0999']);
  });

  it('anything else at once, and toOverlay does not write it again', () => {
    const { server, error } = devServer();
    const write = error;
    oneVoice(server, checked([]));
    const failed = new Error('cannot load');
    server.config.logger.error('vite says cannot load', { error: failed });
    server.config.logger.error('a line with no error');
    expect(write.mock.calls.map((c) => c[0])).toEqual(['vite says cannot load', 'a line with no error']);
    toOverlay(server, failed);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('nothing for a page the live check refused: Vite`s overlay shows it, the check already wrote it', () => {
    const { server, error } = devServer();
    oneVoice(server, checked([]));
    const blocked = new Error('TS2322: nope');
    refused.add(blocked);
    server.config.logger.error('Internal server error: TS2322: nope', { error: blocked });
    expect(error).not.toHaveBeenCalled();
  });
});
