/**
 * The icons of the guide in the editor, asked as an editor asks: the names a prop of type `Icon`
 * takes, the errors, `var(--guide-icon-`, and a file added with the server alive.
 */

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CompletionRequest,
  DidChangeWatchedFilesNotification,
  DocumentDiagnosticRequest,
  type CompletionItem,
  type CompletionList,
  type FullDocumentDiagnosticReport,
} from 'vscode-languageserver-protocol/node';
import { nodeFileSystem, toPosix } from '@fudic/typecheck';
import { startHarness, type Harness } from './_harness.js';

const SVG = '<svg viewBox="0 0 24 24"/>';
const BOX = 'src/x-box.fud';
const box = (markup: string, css = ''): string =>
  `<link rel="component" href="./x-icon.fud">\n<head><style>${css}</style></head>\n<x-box>\n  <template shadowrootmode="open">${markup}</template>\n</x-box>\n`;

let harness: Harness;
let version = 1;

beforeAll(async () => {
  const root = toPosix(nodeFileSystem().realPath(toPosix(mkdtempSync(join(tmpdir(), 'fudic-lsp-icons-')))));
  const files: Record<string, string> = {
    'package.json': '{ "name": "app" }',
    'fudic.json': '{ "guide": { "pieces": "src/guide" } }',
    'tsconfig.json': JSON.stringify({
      compilerOptions: { target: 'ES2024', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [] },
      include: ['src'],
    }),
    'src/guide/icons/close.svg': SVG,
    'src/guide/icons/arrow-up.svg': SVG,
    'src/guide/icons/bad.svg': '<svg/>',
    'src/x-icon.fud': '@code {\n  const { name } = props<{ name?: Icon }>();\n}\n<x-icon><template shadowrootmode="open"><i>@name</i></template></x-icon>\n',
    [BOX]: box('<x-icon .name="close"></x-icon>'),
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  harness = await startHarness({ root, warmup: BOX });
}, 60_000);
afterAll(() => harness.stop());

async function write(text: string): Promise<string> {
  const { uri } = await harness.open(BOX);
  await harness.change(uri, text, ++version);
  return uri;
}

async function offered(marked: string): Promise<string[]> {
  const { text, position } = harness.cursor(marked);
  const uri = await write(text);
  const answer = (await harness.client.sendRequest(CompletionRequest.type, { textDocument: { uri }, position })) as CompletionList | CompletionItem[] | null;
  return (Array.isArray(answer) ? answer : (answer?.items ?? [])).map((item) => item.label);
}

async function said(text: string, relative = BOX): Promise<string[]> {
  const uri = relative === BOX ? await write(text) : (await harness.open(relative, undefined, 'json')).uri;
  const report = (await harness.client.sendRequest(DocumentDiagnosticRequest.type, { textDocument: { uri } })) as FullDocumentDiagnosticReport;
  return report.items.filter((d) => d.severity === 1).map((d) => String(d.code));
}

describe('the icons in the editor', () => {
  it('the value of a prop of type Icon offers the names there are', async () => {
    const names = await offered(box('<x-icon .name="|"></x-icon>'));
    expect(names).toEqual(expect.arrayContaining(['arrow-up', 'close']));
    expect(names).not.toContain('bad');
    // The names in scope too, while nothing is written; a name begun is one of the icons.
    expect(names).toContain('@()');
    expect(await offered(box('<x-icon .name="arr|"></x-icon>'))).toEqual(['arrow-up', 'close']);
    expect(await offered(box('<x-icon .name="arrow-|"></x-icon>'))).toEqual(['arrow-up', 'close']);
    expect(await offered(box('<x-icon .name=|></x-icon>'))).toContain('close');
    expect(await offered(box('<x-icon .name=arr|></x-icon>'))).toEqual(['arrow-up', 'close']);
    expect(await offered(box('<x-icon .name="@|"></x-icon>'))).not.toContain('close');
    expect(await offered(box('<x-icon .other="|" id="|"></x-icon>'.replace(' id="|"', '')))).not.toContain('close');
    expect(await offered(box('<i title="|"></i>'))).not.toContain('close');
  });

  it('a name there is not is red, and so are a value nobody can read and an icon of the CSS', async () => {
    expect(await said(box('<x-icon .name="close"></x-icon>'))).toEqual([]);
    expect(await said(box('<x-icon .name="nope"></x-icon>'))).toEqual(['2322']);
    expect(await said(box('<x-icon .name=@(1 > 0 ? "close" : pick)></x-icon>'))).toContain('FUD1640');
    expect(await said(box('', 'i { mask: var(--guide-icon-nope); }'))).toEqual(['FUD1642']);
  });

  it('var(--guide-icon- offers them in a <style>', async () => {
    const names = await offered(box('<i></i>', 'i { mask: var(--guide-icon-|); }'));
    expect(names).toEqual(expect.arrayContaining(['--guide-icon-arrow-up', '--guide-icon-close']));
  });

  it('a file of icons/ that is no icon is said on fudic.json', async () => {
    expect(await said('', 'fudic.json')).toContain('FUD1641');
  });

  it('a file added is a name more, with no restart', async () => {
    expect(await said(box('<x-icon .name="logo"></x-icon>'))).toEqual(['2322']);
    const file = 'src/guide/icons/logo.svg';
    writeFileSync(join(harness.root, file), SVG);
    await harness.client.sendNotification(DidChangeWatchedFilesNotification.type, { changes: [{ uri: harness.uriOf(file), type: 1 }] });
    expect(await said(box('<x-icon .name="logo"></x-icon>'))).toEqual([]);
    expect(await offered(box('<x-icon .name="|"></x-icon>'))).toContain('logo');
  });
});
