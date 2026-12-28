/**
 * Finding 86 — `providedByHost`: the pages whose root registry the host that mounts them fills.
 * `@fudic/testing` writes a host page to mount a component in, and the test gives its services as
 * `providers`: an `inject` nothing in the page registers is no error there. Anywhere else it is
 * `FUD0680`, as before. Driven at the hook, as `dropped-diagnostics.test.ts` explains.
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CheckReport } from '@fudic/typecheck';
import { fudic } from '../src/index.js';
import type { PluginLog, ReportContext } from '../src/report.js';

vi.mock('@fudic/typecheck', async (importOriginal) => {
  const original = await importOriginal<typeof import('@fudic/typecheck')>();
  const clean: CheckReport = { problems: [], project: [], inputs: [] };
  return { ...original, createProjectChecker: () => ({ check: () => clean, invalidate: () => undefined }) };
});

const LAYOUT = '<!DOCTYPE html>\n<html>\n<head>@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';

/** A component that injects a class some ancestor would provide: nothing registers it. */
const SHELF = `@code {
  import { inject } from "@fudic/di";
  import { Basket } from "./basket";
  const basket = inject(Basket);
}
<x-shelf><template shadowrootmode="open"><p>@basket.items.length</p></template></x-shelf>
`;

/** A page that holds it, and nothing that provides it. */
const PAGE = `<link rel="layout" href="./_layout.fud">
<link rel="component" href="./x-shelf.fud">
<x-shelf></x-shelf>
`;

let root = '';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'fudic-hosted-'));
  for (const dir of ['routes', 'hosted']) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, '_layout.fud'), LAYOUT);
    writeFileSync(join(root, dir, 'x-shelf.fud'), SHELF);
    writeFileSync(join(root, dir, 'basket.ts'), 'export class Basket { readonly items: string[] = []; }\n');
    writeFileSync(join(root, dir, 'page.fud'), PAGE);
  }
});

function context(): ReportContext & { errors: PluginLog[] } {
  const errors: PluginLog[] = [];
  return {
    errors,
    warn: vi.fn<(log: PluginLog) => void>(),
    addWatchFile: vi.fn<(file: string) => void>(),
    error: (log: PluginLog): never => {
      errors.push(log);
      throw Object.assign(new Error(log.message), log);
    },
  } as ReportContext & { errors: PluginLog[] };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function plugin(): any {
  const p = fudic({ routesDir: 'routes', providedByHost: /[\\/]hosted[\\/]/u }) as any;
  p.config({}, { command: 'serve', mode: 'development' });
  p.configResolved({ root, base: '/', command: 'serve', build: { outDir: 'dist' } });
  return p;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

describe('providedByHost, and the icon a test gives', () => {
  const ICON = `@code {
  const { name } = props<{ name: Icon }>();
}
<x-mark><template shadowrootmode="open"><svg><use href=@("fudic:icons#" + name)></use></svg></template></x-mark>
`;
  const GIVEN = `<link rel="layout" href="./_layout.fud">
<link rel="component" href="./x-mark.fud">
<x-mark .name=@(data["name"])></x-mark>
`;

  it('is a value: the page of a harness compiles, and any other says FUD1640', async () => {
    for (const dir of ['routes', 'hosted']) {
      writeFileSync(join(root, dir, 'x-mark.fud'), ICON);
      writeFileSync(join(root, dir, 'given.fud'), GIVEN);
    }
    const out = await plugin().transform.call(context(), '', join(root, 'hosted', 'given.fud'));
    expect(out.code).toContain('x-mark');
    await expect(plugin().transform.call(context(), '', join(root, 'routes', 'given.fud'))).rejects.toThrow(/FUD1640/u);
  });
});

describe('providedByHost (finding 86)', () => {
  it('a page the host fills the registry of compiles: the host registers', async () => {
    const out = await plugin().transform.call(context(), '', join(root, 'hosted', 'page.fud'));
    expect(out.code).toContain('x-shelf');
  });

  it('any other page still says FUD0680', async () => {
    await expect(plugin().transform.call(context(), '', join(root, 'routes', 'page.fud'))).rejects.toThrow(/FUD0680/u);
  });
});
