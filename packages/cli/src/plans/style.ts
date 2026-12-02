/**
 * `fudic g style <name>` (BUG-50 §4.7): a global stylesheet of the project — `<name>.css` in its
 * `src/styles/` and `"globalStyles": { "<name>": "src/styles/<name>.css" }` in its `fudic.json`.
 * Every component of the project adopts it, after the sheets of the libraries it uses.
 *
 * With `--chosen` (CLI-10) it goes in `styles` instead: a sheet a component adopts only when its
 * root template names it, `shadowrootadoptedstylesheets="<name>"`.
 *
 * In a library the sheet is part of what it publishes, so its `package.json` lists it in
 * `files` and `exports` as well: an app that uses the library reads it from there.
 */

import { STYLE_NAME_PATTERN } from '@fudic/config';
import { FUD0456 } from '@fudic/diagnostics';
import { joinPosix } from '../paths.js';
import { targetChange } from '../project.js';
import { renderTemplate } from '../templates.js';
import { configChange, readConfigObject } from '../workspace/config-edit.js';
import { projectName } from '../workspace/modules.js';
import { resolveTarget, type Target } from '../workspace/target.js';
import { nodeReadIo, type ReadIo } from '../io.js';
import { EMPTY_PLAN, type CliError, type FileChange, type Plan, type StyleOptions } from '../types.js';

/** Where a global stylesheet goes, relative to the project's root. */
const STYLES_DIR = 'src/styles';

export function planStyle(name: string, opts: StyleOptions, io: ReadIo = nodeReadIo()): Promise<Plan> {
  if (!STYLE_NAME_PATTERN.test(name)) return Promise.resolve({ ...EMPTY_PLAN, errors: [FUD0456({ problem: 'name', name })] });
  const resolved = resolveTarget(opts, io);
  if (resolved.target === undefined) return Promise.resolve({ ...EMPTY_PLAN, errors: resolved.errors });
  const target = resolved.target;

  const config = readConfigObject(target, io);
  const field = opts.chosen ? 'styles' : 'globalStyles';
  const styles = (config[field] ?? {}) as Record<string, string>;
  // One name is one sheet, in either map: a component that names it must know which.
  const taken = (config['globalStyles'] as Record<string, string> | undefined)?.[name] ?? (config['styles'] as Record<string, string> | undefined)?.[name];
  if (taken !== undefined) return Promise.resolve({ ...EMPTY_PLAN, errors: [FUD0456({ problem: 'taken', name, path: taken })] });

  // Beside the rest of the project's CSS, in `src/`, and not in its root (CLI-25).
  const file = `${STYLES_DIR}/${name}.css`;
  const project = projectName(target);
  const changes: FileChange[] = [];
  const errors: CliError[] = [];
  const sheet = targetChange(opts.cwd, joinPosix(target.dir, file), renderTemplate(opts.chosen ? 'styles/chosen.css.tmpl' : 'styles/global.css.tmpl', { project, name }), opts.force, io);
  if (sheet.error !== undefined) errors.push(sheet.error);
  if (sheet.change !== undefined) changes.push(sheet.change);
  changes.push(configChange(target, { ...config, [field]: { ...styles, [name]: file } }, io));
  if (target.config.kind === 'lib') changes.push(published(target, file, io));

  return Promise.resolve({
    ...EMPTY_PLAN,
    changes,
    errors,
    report: [
      '',
      `Created ${file} in ${project}`,
      opts.chosen
        ? `  adopted by the components that name it: <template shadowrootmode="open" shadowrootadoptedstylesheets="${name}">`
        : `  adopted by every component of ${project}, after the sheets of the libraries it uses`,
    ],
  });
}

/** The library's `package.json` with `file` in `files` and in `exports`. */
function published(target: Target, file: string, io: ReadIo): FileChange {
  const path = joinPosix(target.path, 'package.json');
  const before = io.read(path);
  const manifest = JSON.parse(before) as Record<string, unknown>;
  const files = (manifest['files'] ?? []) as string[];
  const exports = (manifest['exports'] ?? {}) as Record<string, unknown>;
  const next = {
    ...manifest,
    // A folder it already publishes (`src`) takes the sheet in with it.
    files: files.some((entry) => file === entry || file.startsWith(`${entry.replace(/\/$/u, '')}/`)) ? files : [...files, file],
    exports: { ...exports, [`./${file}`]: `./${file}` },
  };
  return { kind: 'modify', path: joinPosix(target.dir, 'package.json'), contents: `${JSON.stringify(next, null, 2)}\n`, before };
}
