/**
 * The warning when proxy headers arrive and `trustProxy` is off (SDD-90 §3.8, criterion 17):
 * once per server, never with `trustProxy` or without those headers, and the answer unchanged.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ManifestHeaders } from '@fudic/transport';
import { createServer, type ServerOptions } from '../src/index.js';
import { navigate, pageModule, testApp } from './helpers.js';

/** Whatever `onWarning` is told: the type of its argument, not a name this test imports. */
type Diagnostic = Parameters<NonNullable<ServerOptions['onWarning']>>[0];

const HEADERS: ManifestHeaders = {
  page: { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload', 'X-Custom': '1' },
  sw: {},
  assets: [],
};

const app = () => testApp({ headers: HEADERS, routes: [{ pattern: '/', module: pageModule() }] });

/** A server whose warnings land in the returned spy. */
function warned(options: ServerOptions = {}) {
  const onWarning = vi.fn<(diagnostic: Diagnostic) => void>();
  return { server: createServer(app(), { ...options, onWarning }), onWarning };
}

/** What a response says, without the parts that change on every request (the nonce). */
async function shape(response: Response | null) {
  expect(response).not.toBeNull();
  const headers = [...response!.headers.keys()].sort();
  return { status: response!.status, headers, hsts: response!.headers.get('strict-transport-security') };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('FUD1604: proxy headers with trustProxy off', () => {
  it('criterion 17: two requests with X-Forwarded-Proto, one call with FUD1604', async () => {
    const { server, onWarning } = warned();
    await server.fetch(navigate('/', { 'x-forwarded-proto': 'https' }));
    await server.fetch(navigate('/', { 'x-forwarded-proto': 'https' }));
    expect(onWarning).toHaveBeenCalledTimes(1);
    const [diagnostic] = onWarning.mock.calls[0]!;
    expect(diagnostic.code).toBe('FUD1604');
    expect(diagnostic.message).toContain('serve.trustProxy');
  });

  it('criterion 17: with Forwarded: proto=https, the same', async () => {
    const { server, onWarning } = warned();
    await server.fetch(navigate('/', { forwarded: 'proto=https' }));
    await server.fetch(navigate('/', { forwarded: 'proto=https' }));
    expect(onWarning).toHaveBeenCalledTimes(1);
    expect(onWarning.mock.calls[0]![0].code).toBe('FUD1604');
  });

  it('once per server, not once per header kind', async () => {
    const { server, onWarning } = warned();
    await server.fetch(navigate('/', { forwarded: 'proto=https' }));
    await server.fetch(navigate('/', { 'x-forwarded-proto': 'https' }));
    expect(onWarning).toHaveBeenCalledTimes(1);
  });

  it('a request without them first does not use the warning up', async () => {
    const { server, onWarning } = warned();
    await server.fetch(navigate('/'));
    expect(onWarning).not.toHaveBeenCalled();
    await server.fetch(navigate('/', { 'x-forwarded-proto': 'https' }));
    expect(onWarning).toHaveBeenCalledTimes(1);
  });

  it('each server created warns on its own', async () => {
    const first = warned();
    const second = warned();
    await first.server.fetch(navigate('/', { 'x-forwarded-proto': 'https' }));
    await second.server.fetch(navigate('/', { 'x-forwarded-proto': 'https' }));
    expect(first.onWarning).toHaveBeenCalledTimes(1);
    expect(second.onWarning).toHaveBeenCalledTimes(1);
  });

  it('criterion 17: with trustProxy, no call', async () => {
    const { server, onWarning } = warned({ trustProxy: true });
    await server.fetch(navigate('/', { 'x-forwarded-proto': 'https' }));
    await server.fetch(navigate('/', { forwarded: 'proto=https' }));
    expect(onWarning).not.toHaveBeenCalled();
  });

  it('criterion 17: without those headers, no call', async () => {
    const { server, onWarning } = warned();
    await server.fetch(navigate('/'));
    await server.fetch(navigate('/', { 'x-forwarded-host': 'app.example' }));
    expect(onWarning).not.toHaveBeenCalled();
  });

  it('criterion 17: the answer is the same with the warning as without it, and still no HSTS', async () => {
    const plain = await shape(await createServer(app(), { onWarning: () => undefined }).fetch(navigate('/')));
    const { server, onWarning } = warned();
    const proxied = await shape(await server.fetch(navigate('/', { 'x-forwarded-proto': 'https' })));
    expect(onWarning).toHaveBeenCalledTimes(1);
    expect(proxied).toEqual(plain);
    expect(proxied.hsts).toBeNull();
  });

  it('never turns trustProxy on: the second request is still plain HTTP', async () => {
    const { server } = warned();
    await server.fetch(navigate('/', { 'x-forwarded-proto': 'https' }));
    const second = await server.fetch(navigate('/', { 'x-forwarded-proto': 'https' }));
    expect(second!.headers.has('strict-transport-security')).toBe(false);
  });

  it('by default, console.warn with the code and the message', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const server = createServer(app());
    await server.fetch(navigate('/', { 'x-forwarded-proto': 'https' }));
    await server.fetch(navigate('/', { 'x-forwarded-proto': 'https' }));
    expect(warn).toHaveBeenCalledTimes(1);
    const written = warn.mock.calls[0]!.map(String).join(' ');
    expect(written).toContain('FUD1604');
    expect(written).toContain('serve.trustProxy');
  });
});

describe('FUD1604 on a path the app does not have', () => {
  it('notFound warns too, and then fetch does not again', async () => {
    const { server, onWarning } = warned();
    await server.notFound(navigate('/missing', { 'x-forwarded-proto': 'https' }));
    await server.fetch(navigate('/', { 'x-forwarded-proto': 'https' }));
    expect(onWarning).toHaveBeenCalledTimes(1);
  });

  it('notFound with trustProxy: no call', async () => {
    const { server, onWarning } = warned({ trustProxy: true });
    await server.notFound(navigate('/missing', { 'x-forwarded-proto': 'https' }));
    expect(onWarning).not.toHaveBeenCalled();
  });
});
