/**
 * What the client is launched with (SDD-25 §4.1).
 */

import { describe, expect, it } from 'vitest';
import { FILE_EVENTS, buildClientLaunch } from '../src/client-options.js';
import type { FudicSettings } from '../src/settings.js';

const settings: FudicSettings = {
  serverPath: null,
  trace: 'off',
  templateDiagnostics: true,
  formatEnable: true,
  exposeVirtualFiles: false,
};

describe('buildClientLaunch', () => {
  it('watches the things that invalidate the server', () => {
    // Missing any one of them is a silent failure with a slow diagnosis: `.fud` and a new
    // component never resolves, `tsconfig` and the program keeps stale options,
    // `package.json` and the server keeps typechecking with the previous TypeScript,
    // `fudic.json` and the snippet keeps proposing the prefix the project had before.
    expect(buildClientLaunch(settings, '/srv.js', '/lib').fileEvents).toEqual(FILE_EVENTS);
    expect(FILE_EVENTS).toEqual([
      '**/*.fud',
      '**/tsconfig*.json',
      '**/package.json',
      '**/fudic.json',
      // The style sheets, whose tokens `var(--` offers (SDD-63 §3.5).
      '**/*.css',
      '**/icons/*.svg',
      // What an open .fudspec is validated against (SDD-52 criterion 25): a term module deleted
      // on disk, or a fixture renamed, changes its diagnostics without reopening it.
      '**/fudic/terms/**/*.js',
      '**/*.fixture.ts',
      // The catalogs a hover over a message reads (SDD-58 criterion 33).
      '**/src/locales/**/*.json',
      // The contracts (SDD-60 criterion 27): a rule changed in one .fudapi revalidates the one
      // that uses it, without reopening it.
      '**/*.fudapi',
      // Who implements a contract (SDD-75 criterion 12).
      '**/src/server/**',
      '**/src/browser/**',
      '**/src/pipes/**',
      // The headers of an app (SDD-84 criterion 33): the Trusted Types a page requires, and what
      // the build left about what its output needs.
      '**/*.headers',
      '**/.fudic/csp-needs.json',
    ]);
  });

  it('selects file-scheme fudic, fudspec, fudapi and css documents fudic.json and the .headers only (SDD-52 criterion 26, SDD-60 §4.10, SDD-63 §3.5, SDD-81 criterion 34, SDD-84 §3.8)', () => {
    expect(buildClientLaunch(settings, '/srv.js', '/lib').documentSelector).toEqual([
      { scheme: 'file', language: 'fudic' },
      { scheme: 'file', language: 'fudspec' },
      { scheme: 'file', language: 'fudapi' },
      { scheme: 'file', language: 'css' },
      { scheme: 'file', pattern: '**/fudic.json' },
      { scheme: 'file', language: 'fudheaders' },
    ]);
  });

  it('passes the tsdk and the two fudic options the server declares', () => {
    const launch = buildClientLaunch(
      { ...settings, templateDiagnostics: false, exposeVirtualFiles: true },
      '/srv.js',
      '/lib',
    );

    expect(launch.initializationOptions).toEqual({
      typescript: { tsdk: '/lib' },
      fudic: { templateDiagnostics: false, exposeVirtualFiles: true },
    });
  });

  it('passes an empty tsdk through when degraded', () => {
    // The server's own contract: an absent tsdk arrives as an empty string, not as a
    // missing field, so it degrades instead of throwing on a missing property.
    expect(buildClientLaunch(settings, '/srv.js', '').initializationOptions.typescript.tsdk).toBe('');
  });
});
