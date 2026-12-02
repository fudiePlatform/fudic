/**
 * SDD-89 §4.4, criterion 21 — `FUD1591` in the editor: a second `fudic:css` marker in a layout,
 * or one in a route, said while the file is written, over the `<link>`.
 */

import { describe, expect, it } from 'vitest';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { URI } from 'vscode-uri';
import { DocumentCache } from '../../src/document-cache.js';
import { ProjectConfigs } from '../../src/project-config.js';
import { RequestStats } from '../../src/stats.js';
import { createFudicService } from '../../src/services/plugin.js';
import { WorkspaceIndex } from '../../src/workspace-index.js';
import { fakeServiceContext, TOKEN } from '../_lsp.js';
import { memoryFs } from '../_support.js';

const MARKER = '<link rel="stylesheet" href="fudic:css">';
const LAYOUT = (head: string): string =>
  `<!DOCTYPE html>\n<html>\n<head>${head}@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n`;

async function diagnose(path: string, text: string): Promise<{ code: unknown; at: string }[]> {
  const fs = memoryFs({
    '/p/package.json': JSON.stringify({ name: 'p' }),
    '/p/fudic.json': JSON.stringify({ id: 'p' }),
    '/p/src/layouts/_layout.fud': LAYOUT(MARKER),
    [path]: text,
  });
  const index = new WorkspaceIndex(fs);
  index.scan('/p');
  const cached = new DocumentCache(index).get(path, 1, text);
  const uri = URI.file(path).toString();
  const document = TextDocument.create(uri, 'fud', 1, text);
  const service = createFudicService({ index, stats: new RequestStats(), typescript: true, configs: new ProjectConfigs(fs) }).create(
    fakeServiceContext({ [uri]: cached }, () => undefined, {}),
  );
  const found = (await service.provideDiagnostics?.(document, TOKEN)) ?? [];
  return found
    .filter((d) => d.code === 'FUD1591')
    .map((d) => ({ code: d.code, at: text.slice(document.offsetAt(d.range.start), document.offsetAt(d.range.end)) }));
}

describe('FUD1591 in the editor (criterion 21)', () => {
  it('nothing for one marker in the layout\'s <head>', async () => {
    expect(await diagnose('/p/src/layouts/_layout.fud', LAYOUT(MARKER))).toEqual([]);
  });

  it('a second marker in the layout, over the second', async () => {
    const second = '<link rel="stylesheet" href="fudic:css?inline">';
    expect(await diagnose('/p/src/layouts/_layout.fud', LAYOUT(`${MARKER}${second}`))).toEqual([{ code: 'FUD1591', at: second }]);
  });

  it('a marker in a route, over it', async () => {
    const route = `<link rel="layout" href="../layouts/_layout.fud">\n<head><title>t</title>${MARKER}</head>\n<p>x</p>\n`;
    expect(await diagnose('/p/src/routes/index.fud', route)).toEqual([{ code: 'FUD1591', at: MARKER }]);
  });
});
