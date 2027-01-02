/**
 * What search engines and agents read of the whole website: `robots.txt`, `sitemap.xml`,
 * `llms.txt` and the ARD catalogue, as the build left them. Only requests, so one browser is enough.
 *
 * `ard-entry.schema.json` is the schema of ARD 1.0, from
 * https://github.com/ards-project/ard-spec/tree/main/spec/schemas (Apache-2.0).
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { expect, test, type APIRequestContext } from '@playwright/test';

const SITE = 'https://fudic.dev';

const read = (path: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8'));

/** The URL of every page the builds wrote. */
const BUILT = ['site', 'mcp', 'tutorials', 'components'].flatMap((app) => {
  const { base, pages } = read(`../apps/${app}/.fudic/edge/deploy.json`) as { base: string; pages: { path: string }[] };
  return pages.map(({ path }) => `${SITE}${base}${path.slice(1)}`);
});

async function text(request: APIRequestContext, path: string): Promise<string> {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  return response.text();
}

/** Each `<loc>` of the sitemap with its languages. */
async function sitemap(request: APIRequestContext): Promise<ReadonlyMap<string, ReadonlyMap<string, string>>> {
  const xml = await text(request, '/sitemap.xml');
  return new Map(
    [...xml.matchAll(/<url>(.*?)<\/url>/gsu)].map(([, url]) => [
      /<loc>(.*?)<\/loc>/u.exec(url!)![1]!,
      new Map([...url!.matchAll(/hreflang="([^"]+)" href="([^"]+)"/gu)].map(([, lang, href]) => [lang!, href!])),
    ]),
  );
}

test.describe('what search engines and agents read', () => {
  test.skip(({ browserName, channel }) => browserName !== 'chromium' || channel !== 'chrome', 'requests only: once is enough');

  test('robots.txt gives the three content signals, blocks nobody and names the sitemap', async ({ request }) => {
    const robots = await text(request, '/robots.txt');
    expect(robots).toMatch(/^Content-Signal: search=yes, ai-input=yes, ai-train=yes$/mu);
    expect(robots).toMatch(/^Sitemap: https:\/\/fudic\.dev\/sitemap\.xml$/mu);
    expect(robots).not.toMatch(/^Disallow:\s*\S/mu);
  });

  test('sitemap.xml has every page, and the languages of each one name each other', async ({ request }) => {
    const urls = await sitemap(request);
    expect(BUILT.filter((url) => !urls.has(url) && !urls.has(url.replace(/\/$/u, '')))).toEqual([]);
    for (const [url, alternates] of urls) {
      expect([...alternates.keys()].sort(), url).toEqual(['en', 'es', 'x-default']);
      expect([...alternates.values()], url).toContain(url);
      for (const other of alternates.values()) expect(urls.get(other), `${url} -> ${other}`).toEqual(alternates);
    }
  });

  test('every page of sitemap.xml the build wrote answers', async ({ request }) => {
    const urls = [...(await sitemap(request)).keys()];
    // Painted per request, not files: the page of each diagnostic and their search.
    const files = urls.filter((url) => !url.includes('/docs/reference/diagnostics'));
    expect(files.length).toBeGreaterThanOrEqual(BUILT.length);
    for (const url of files) await text(request, url.slice(SITE.length));
  });

  test('llms.txt maps every page the build wrote, and says how to start', async ({ request }) => {
    const llms = await text(request, '/llms.txt');
    expect(llms).toMatch(/^# Fudic\n\n> /u);
    expect(llms).toContain('npm install -g @fudic/cli\nfudic new my-app');
    expect(llms).not.toContain('npx @fudic/cli');
    const linked = new Set([...llms.matchAll(/^- \[.*?\]\((https:\/\/fudic\.dev[^)]*)\)/gmu)].map(([, url]) => url!));
    expect(BUILT.filter((url) => !linked.has(url))).toEqual([]);
    // Every tutorial but the home is under its category.
    const loose = /^## Tutorials\n\n(.*?)\n\n/msu.exec(llms)?.[1]?.split('\n') ?? [];
    expect(loose).toHaveLength(1);
  });

  test('the ARD catalogue is valid, with the Fudic MCP server in it', async ({ request }) => {
    const source = await text(request, '/.well-known/ard.json');
    expect(await text(request, '/.well-known/ai-catalog.json')).toBe(source);
    const manifest = JSON.parse(source) as {
      specVersion: string;
      entries: { identifier: string; version: string; representativeQueries: string[]; data: { version: string; remotes?: unknown } }[];
    };
    const ajv = new Ajv2020({ strict: false, validateFormats: false });
    const schema = read('./ard-entry.schema.json') as { $id: string };
    ajv.addSchema(schema);
    for (const [definition, value] of [['ArdManifest', manifest], ...manifest.entries.map((entry) => ['ArdEntry', entry])] as [string, unknown][]) {
      const validate = ajv.compile({ $ref: `${schema.$id}#/$defs/${definition}` });
      expect(validate(value), JSON.stringify(validate.errors)).toBe(true);
    }
    // What the conformance tool of ARD asks beyond the schema.
    expect(manifest.specVersion).toBe('1.0');
    expect(manifest.entries).toHaveLength(1);
    const [mcp] = manifest.entries;
    expect(mcp!.identifier).toMatch(/^urn:air:fudic\.dev:[^:]+:[^:]+$/u);
    expect(mcp!.representativeQueries.length).toBeGreaterThanOrEqual(2);
    expect(mcp!.representativeQueries.length).toBeLessThanOrEqual(5);
    expect(mcp!.version).toBe((read('../../packages/mcp/package.json') as { version: string }).version);
    expect(mcp!.data.version).toBe(mcp!.version);
    // It runs on the developer's machine: no address is offered.
    expect(mcp!.data.remotes).toBeUndefined();
  });
});
