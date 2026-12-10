/**
 * `fudic.json` from the build's point of view (SDD-41 §3.3).
 *
 * The plugin reads the project's configuration next to `sw.json` and exposes what needs it
 * — today the `id`, which BUG-33 uses to namespace this application's caches. It is NOT a
 * plugin option and `FudicOptions` does not gain one: the configuration belongs to the
 * project, and a plugin that redefined it would be a second place to declare the same fact.
 *
 * Both are errors. A malformed file (`FUD0725`) is the same error here as in the CLI: one code,
 * one severity, wherever it is caught (SDD-50). A `sw.json` with no `id` has no correct
 * behaviour to degrade to either — the caches would be named after nothing.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildTargetOf, CONFIG_FILE, readProjectConfig, type ConfigIo, type ProjectConfig } from '@fudic/config';
import { FUD0726, type FileDiagnostic } from '@fudic/diagnostics';

export interface ProjectResult {
  /** `null` when there is no `fudic.json`, or it is unusable. */
  readonly config: ProjectConfig | null;
  /**
   * What the build says of the file before anything else: a malformed `fudic.json`, or what has
   * no correct behaviour possible (§5), which stop it; and an entry of `diagnostics` it dropped,
   * which is a warning (`FUD1520`) or, for an error lowered, an error (`FUD1521`).
   */
  readonly errors: readonly FileDiagnostic[];
}

/** The real filesystem, in the shape the reader asks for. */
export function nodeConfigIo(): ConfigIo {
  return {
    exists: (path) => existsSync(path),
    read: (path) => readFileSync(path, 'utf8'),
  };
}

/**
 * The `build.target` the plugin gives a build whose user named none (SDD-83 §3.9): each core
 * browser's last release on the date of the project's Baseline — `widely` with no `fudic.json`.
 * A target the user wrote is theirs, and then this returns nothing.
 *
 * Read at `config` time, before Vite resolves anything: the root is the user's, or the cwd.
 */
export function baselineTarget(
  userConfig: { readonly root?: string; readonly build?: { readonly target?: unknown } } | undefined,
  io: ConfigIo = nodeConfigIo(),
): { readonly target?: string[] } {
  if (userConfig?.build?.target !== undefined) return {};
  const root = resolve(userConfig?.root ?? '.');
  return { target: [...buildTargetOf(readProjectConfig(root, io).config)] };
}

/**
 * Read `<root>/fudic.json` and decide what is fatal.
 *
 * `hasSw` is whether this build emits a Service Worker, not whether a `sw.json` file is
 * lying around: a malformed one produces no worker at all (SDD-20 §4.7), and a project
 * with no worker has no caches to namespace, so demanding an identity of it would be
 * asking for a value nobody reads.
 */
export function readProject(root: string, hasSw: boolean, io: ConfigIo): ProjectResult {
  const { config, diagnostics } = readProjectConfig(root, io);

  const errors: FileDiagnostic[] = [...diagnostics];
  // A malformed file reads as no file: its `id` is not missing, it was not read, and `FUD0725` says why.
  const malformed = diagnostics.some((d) => d.severity === 'error');
  if (hasSw && !malformed && (config?.id ?? '') === '') {
    errors.push(FUD0726({ file: CONFIG_FILE }));
  }

  return { config, errors };
}
