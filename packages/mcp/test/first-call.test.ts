/**
 * Finding 152: the phase of a piece does not depend on which tool a session calls first. Its JSDoc
 * are counted with the project's TypeScript program, which the first call now mounts; before, only
 * a check did, and a session that began with `fudic_spec_run` or `fudic_record` was told to
 * document props that already had their JSDoc.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Checks } from '../src/checks.js';
import { phasesOf } from '../src/phases.js';
import { newApp } from './helpers.js';

const BADGE = `@code {
  /** A badge with a short text. */
  const { label } = props<{
    /** The text the badge shows. */
    label: string;
  }>();
}

<app-badge>
  <template shadowrootmode="open"><span>@label</span></template>
</app-badge>
`;

let app: { readonly root: string; dispose(): void };

beforeAll(async () => {
  app = await newApp();
  mkdirSync(join(app.root, 'src/components'), { recursive: true });
  writeFileSync(join(app.root, 'src/components/app-badge.fud'), BADGE);
}, 120_000);

afterAll(() => app.dispose());

it('the first call of a session counts the JSDoc of the props, with no check before it', async () => {
  const checks = new Checks(app.root);
  const badge = (await phasesOf(app.root, checks)).find((u) => u.piece.endsWith('app-badge.fud'))!;
  expect(badge.documented).toBe('1/1');
}, 120_000);
