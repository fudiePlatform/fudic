/** What the tests of the folder connector build their groups and their machine with. */

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { BuiltApp, CommandResult, DeployIo, DeployUnit, RunningCommand } from '@fudic/deploy';

/** A fresh folder of this run. */
export const tempDir = (prefix: string): string => mkdtempSync(join(tmpdir(), `fudic-folder-${prefix}-`));

/** Writes `files` (relative path → text) under `root`. */
export function write(root: string, files: Readonly<Record<string, string>>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

/** A project at `root` with `@fudic/server` installed, its two entries as the real package has them. */
export function withServer(root: string): void {
  write(root, {
    'node_modules/@fudic/server/package.json': JSON.stringify({
      name: '@fudic/server',
      exports: { '.': { types: './d.ts', import: './dist/index.js' }, './node': { default: './dist/node/index.js' } },
    }),
  });
}

/** A built app at `root`, with what `options` says under `deploy["fudic-connector-folder"]`. */
export function builtApp(root: string, over: Partial<BuiltApp> = {}, options: Readonly<Record<string, unknown>> = { to: '../published' }): BuiltApp {
  return {
    id: 'demo',
    root,
    base: '/',
    dist: join(root, 'dist'),
    server: join(root, '.fudic', 'edge', 'server.mjs'),
    runtimePrefix: '/_fudic/',
    pages: [],
    links: [],
    pageHeaders: {},
    assetsHeaders: [],
    ownFiles: { manifest: '/fudic-routes.json' },
    uploads: false,
    maxUpload: 0,
    deploy: { target: 'fudic-connector-folder', group: 'demo', options },
    ...over,
  };
}

/** A group of `apps`, carrying their runtime. */
export const unitOf = (apps: readonly BuiltApp[], name = 'demo'): DeployUnit => ({ name, apps, runtime: apps });

export interface Started {
  readonly command: string;
  readonly args: readonly string[];
  readonly options: { readonly cwd?: string; readonly env?: Readonly<Record<string, string>>; readonly line: (text: string) => void };
}

/** A `DeployIo` that runs nothing and writes down what it was asked. */
export function fakeIo(root: string, exited: Promise<number> = new Promise(() => {})) {
  const logged: string[] = [];
  const started: Started[] = [];
  let stops = 0;
  const io: DeployIo = {
    root,
    log: (line) => void logged.push(line),
    run: (): Promise<CommandResult> => Promise.reject(new Error('the folder connector runs no command')),
    start: (command, args, options): RunningCommand => {
      started.push({ command, args, options });
      return {
        exited,
        stop: () => {
          stops += 1;
          return Promise.resolve(0);
        },
      };
    },
  };
  return { io, logged, started, stops: () => stops };
}
