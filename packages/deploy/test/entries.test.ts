/** SDD-94 §3.1–§3.2, criterion 1: what a connector imports, and what only fudic does. */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as main from '../src/index.js';
import * as host from '../src/host.js';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  readonly exports: Readonly<Record<string, unknown>>;
};

describe('the entries of @fudic/deploy', () => {
  it('the main entry: the contract and the helpers to write a connector, nothing else', () => {
    expect(Object.keys(main).sort()).toEqual(
      ['CONTRACT', 'assetLayout', 'headerPlan', 'headersAt', 'importFromProject', 'packageDir', 'parseJsonc', 'shownPath', 'stripJsonc'].sort(),
    );
  });

  it('/host: what the CLI, the Vite plugin and the MCP use', () => {
    expect(Object.keys(host).sort()).toEqual(
      [
        'AVAILABLE_TARGETS',
        'KNOWN_TARGETS',
        'appName',
        'checkOptions',
        'connectorFor',
        'connectorPackage',
        'deployUnits',
        'installCommand',
        'readBuiltApp',
        'schemaProblem',
      ].sort(),
    );
  });

  it('no adapter is left, in either', () => {
    for (const name of [...Object.keys(main), ...Object.keys(host)]) expect(name.toLowerCase()).not.toContain('adapter');
  });

  it('the package publishes both entries', () => {
    expect(Object.keys(manifest.exports)).toEqual(['.', './host', './package.json']);
  });
});
