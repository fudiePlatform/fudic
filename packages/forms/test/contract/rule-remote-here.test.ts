/**
 * Hallazgo 104: where the browser and the server are one process (`@fudic/testing`), a `runs remote`
 * rule of the server variant validates as the browser asks it — not skipped, and async — while a
 * `runs server` rule is still the server's alone. A file of its own: the switch is for the process.
 */

import { afterEach, expect, it } from 'vitest';
import { isAsync } from '../../src/async-flag.js';
import { isServerOnly } from '../../src/server-flag.js';
import { askRemoteRulesHere, loadingFile, resetRegistry, rule } from '../../src/contract/index.js';
import type { AnyForm } from '../../src/types.js';

afterEach(() => {
  loadingFile(undefined);
  resetRegistry();
});

it('after askRemoteRulesHere, a remote rule runs its check here; a server rule is still skipped', async () => {
  loadingFile('server', 'src/server/people.ts');
  const remote = rule<string>({ id: 'rules/people', name: 'alias-held', fails: [['alias-held', []]], server: true, remote: true });
  remote.check(async (v) => v !== 'root');
  const server = rule<string>({ id: 'rules/people', name: 'nif-unique', fails: [['nif-unique', []]], server: true });
  server.check(() => true);

  askRemoteRulesHere();

  const validator = remote.use();
  expect([isServerOnly(validator), isAsync(validator)]).toEqual([false, true]);
  expect(await (validator as (v: string, root: AnyForm) => Promise<unknown>)('root', undefined as unknown as AnyForm)).toEqual({ aliasHeld: true });
  expect(isServerOnly(server.use())).toBe(true);
});
