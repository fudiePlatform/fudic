/**
 * Hallazgo 30 — what `fudic test` and `fudic spec` leave in the `.fudlog` of each piece: the
 * hashes taken before the run, and what the runner left read after it.
 */

import { describe, expect, it } from 'vitest';
import type { HistoryIo } from '@fudic/history';
import { historyIo } from '../src/plans/history.js';
import { beforeRuns, LAST_SPEC_REPORT, recordSpecs, recordTests } from '../src/runs.js';
import { MemoryFs } from './helpers.js';

const ROOT = '/ws';
const NOW = new Date('2026-12-02T10:00:00Z');
const CARD = 'apps/web/src/components/acme-card/acme-card';
const FUD = '<acme-card>\n  <template shadowrootmode="open"><p>card</p></template>\n</acme-card>\n';

/** Two apps: `web` with a piece that has its test and its criteria, `admin` with none. */
function workspace(extra: Readonly<Record<string, string>> = {}): MemoryFs {
  return new MemoryFs(
    {
      'apps/web/fudic.json': '{"id":"web","kind":"app","prefix":"acme"}',
      [`${CARD}.fud`]: FUD,
      [`${CARD}.test.ts`]: "import { test } from 'vitest';\n",
      [`${CARD}.fudspec`]: 'component acme-card\n',
      // A test of no piece: its history has nowhere to go.
      'apps/web/src/services/cart.test.ts': "import { test } from 'vitest';\n",
      'apps/admin/fudic.json': '{"id":"admin","kind":"app","prefix":"ad"}',
      ...extra,
    },
    ROOT,
  );
}

/** The history of a project, kept in the same memory: appends write to `fs`. */
function historyOf(fs: MemoryFs): (dir: string) => HistoryIo {
  const world = { now: () => NOW, git: async () => undefined, user: () => 'sys-user' };
  return (dir) => ({
    ...historyIo(dir, fs, world),
    append: async (path, text) => fs.write(path, (fs.exists(path) ? fs.read(path) : '') + text),
  });
}

const WEB = `${ROOT}/apps/web`;
const ADMIN = `${ROOT}/apps/admin`;
const LOG = `${CARD}.fudlog`;

describe('fudic test in the history (30)', () => {
  it('writes a tests line for each piece whose tests ran, with the hash taken before', async () => {
    const fs = workspace();
    const befores = await beforeRuns('test', [WEB, ADMIN], fs, historyOf(fs));
    expect([...befores[0]!.snapshot.hashes.keys()]).toEqual(['src/components/acme-card/acme-card.fud']);
    expect(befores[1]!.snapshot.hashes.size).toBe(0);

    fs.write(
      `${ROOT}/outcomes.json`,
      JSON.stringify([
        { file: `${ROOT}/${CARD}.test.ts`, pass: 2, fail: 1, broken: 0 },
        { file: `${WEB}/src/services/cart.test.ts`, pass: 1, fail: 0, broken: 0 },
      ]),
    );
    await recordTests(befores, `${ROOT}/outcomes.json`, fs);

    expect(fs.at(LOG)).toMatch(/^2026-12-02T10:00Z -{7} tests\s+red 2\/3\s+hash [0-9a-f]{12}\s+tests [0-9a-f]{12}\n$/u);
    expect(fs.paths().filter((path) => path.endsWith('.fudlog'))).toEqual([LOG]);
  });

  it('writes nothing when the runner left no counts', async () => {
    const fs = workspace();
    const befores = await beforeRuns('test', [WEB], fs, historyOf(fs));
    await recordTests(befores, `${ROOT}/missing.json`, fs);
    expect(fs.paths().some((path) => path.endsWith('.fudlog'))).toBe(false);
  });
});

describe('fudic spec in the history (30)', () => {
  const report = (verdict: string) => JSON.stringify([{ spec: 'src/components/acme-card/acme-card.fudspec', id: 'renders', verdict }]);

  it('writes a spec_run line from the report the workbench left', async () => {
    const fs = workspace();
    const [before] = await beforeRuns('spec', [WEB], fs, historyOf(fs));
    expect(before!.last).toBeUndefined();
    fs.write(`${WEB}/${LAST_SPEC_REPORT}`, report('fail'));
    await recordSpecs(before!, fs);
    expect(fs.at(LOG)).toMatch(/ spec_run\s+fail 0\/1 /u);
  });

  it('writes nothing when the run left the report as it was, or none', async () => {
    const fs = workspace({ [`apps/web/${LAST_SPEC_REPORT}`]: report('pass') });
    const [before] = await beforeRuns('spec', [WEB], fs, historyOf(fs));
    expect(before!.last).toBe(report('pass'));
    await recordSpecs(before!, fs);

    const [none] = await beforeRuns('spec', [ADMIN], fs, historyOf(fs));
    await recordSpecs(none!, fs);
    expect(fs.paths().some((path) => path.endsWith('.fudlog'))).toBe(false);
  });
});
