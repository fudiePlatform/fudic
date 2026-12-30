// What each package of the workspace reads, and the print of it: a hash that changes when, and only
// when, something the package is built or tested with does. The close workflow uses it three ways:
// to tell what a branch affects, not to repeat on a pull request what already passed there, and not
// to build again what is built.
//
// A package reads all its files; what its dependencies are made of, not their tests; and what is
// declared in READS. That list cannot fall behind in silence: on a pull request each machine deletes
// what its package has not declared before running its tests (close-prune.mjs), so a test that reads
// something else fails. The exception is a test that walks folders and takes whatever it finds:
// what it walks has to be here.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';

/** What the website's apps share: the folder of `web`, and not the apps in it. */
const OF_WEB = ['web/*', 'web/discovery/'];

/**
 * What a package reads that is not a dependency of its own: another package, with all its
 * dependencies, or files. A folder ends in `/`, `*` is part of a name, and `*.fud` is any `.fud`.
 */
const READS = {
  '@fudic/api': ['examples/basic/', 'packages/*/test/generated/'],
  '@fudic/cli': ['@fudic/example-basic', '@fudic/example-workspace', '@fudic/example-admin', '@fudic/example-tienda', '@fudic/example-ui', '@fudic/example-guia'],
  // Every view of the repository is compiled.
  '@fudic/compiler': ['*.fud', '*.fudapi', 'packages/guide/', 'packages/testing/', 'examples/vista-errores/'],
  // The house rules of the codes, over the source of every package.
  '@fudic/diagnostics': ['packages/*/src/'],
  '@fudic/example-basic': ['@fudic/cli'],
  '@fudic/example-connector-demo': ['@fudic/cli'],
  '@fudic/language-core': ['packages/core/', 'packages/http/'],
  '@fudic/language-server': ['@fudic/example-basic', '@fudic/example-workspace', '@fudic/example-tienda', '@fudic/example-ui', 'packages/terms/', 'packages/vscode/'],
  '@fudic/mcp': ['@fudic/example-basic', '@fudic/example-workspace', '@fudic/example-tienda', '@fudic/example-ui'],
  '@fudic/spec': ['examples/basic/'],
  '@fudic/testing': ['@fudic/testing-app'],
  // Every project of the repository is checked, with the types of what it uses.
  '@fudic/typecheck': [
    '*.fud', '*.fudapi', 'examples/', '@fudic/example-basic', '@fudic/example-connector-demo', '@fudic/example-i18n',
    '@fudic/example-fudapi-editor', '@fudic/example-admin', '@fudic/example-tienda', '@fudic/example-guia',
    '@fudic/example-ui', '@fudic/ui', '@fudic/testing-app', '@fudic/testing', '@fudic/workbench', 'packages/cli/templates/',
    'packages/*/fixtures/', 'packages/compiler/test/fixtures/', 'packages/testing/test/', 'packages/workbench/test/', 'packages/transport/',
  ],
  '@fudic/vite': ['@fudic/example-basic', '@fudic/example-workspace', '@fudic/example-i18n', 'packages/guide/'],
  '@fudic/workbench': ['@fudic/example-basic', '@fudic/terms', '@fudic/testing', 'packages/testing/test/'],
  '@web/site': [...OF_WEB, 'examples/connector-folder/'],
  ...Object.fromEntries(['@web/components', '@web/mcp', '@web/tutorials', '@web/ui'].map((name) => [name, OF_WEB])),
};

/** What everything is built and tested with: the root of the repository but its documents, and the close itself. */
const COMMON = /^(?!.*\.md$|LICENSE$)[^/]+$|^(?:scripts|examples\/pieces-bench)\/|^\.github\/(?:workflows\/close\.yml|scripts\/close-[^/]+)$/u;

const root = process.cwd();

export function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

/** Every package but the root: its test and coverage fan out to all the others, in series. */
export const workspace = JSON.parse(execFileSync('pnpm', ['-r', 'ls', '--json', '--depth', '-1'], { encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 }))
  .map(({ name, path }) => ({ name, dir: relative(root, path).replaceAll('\\', '/') }))
  .filter(({ dir }) => dir !== '')
  .map((pkg) => ({ ...pkg, manifest: JSON.parse(readFileSync(`${pkg.dir}/package.json`, 'utf8')) }));

const byName = new Map(workspace.map((pkg) => [pkg.name, pkg]));
/** The deepest first: a package may be inside the folder of another. */
const byDepth = [...workspace].sort((a, b) => b.dir.length - a.dir.length);

/** The package a file is in. */
export const ownerOf = (path) => byDepth.find(({ dir }) => path.startsWith(`${dir}/`));

export const isCommon = (path) => COMMON.test(path);

/** A test of a package, which nobody who depends on it reads. */
const isTest = (path, { dir }) => /^(?:tests?\/|src\/.*\.test\.ts$)/u.test(path.slice(dir.length + 1));

/** `names` and everything they depend on, in the workspace. */
function closure(names) {
  const all = new Set(names);
  for (const name of all) {
    const { dependencies, devDependencies, peerDependencies } = byName.get(name).manifest;
    for (const dep of Object.keys({ ...dependencies, ...devDependencies, ...peerDependencies })) if (byName.has(dep)) all.add(dep);
  }
  return all;
}

const escaped = (text) => text.replace(/[.+?^${}()|[\]\\]/gu, '\\$&');
const patternOf = (glob) =>
  glob.startsWith('*.') ? new RegExp(`${escaped(glob.slice(1))}$`, 'u') : new RegExp(`^${escaped(glob).replaceAll('*', '[^/]+')}${glob.endsWith('/') ? '' : '$'}`, 'u');

for (const [name, reads] of Object.entries(READS)) {
  for (const read of [name, ...reads]) {
    if (!byName.has(read) && !/[/.]/u.test(read.replace(/^@[^/]+\//u, ''))) throw new Error(`close-inputs: no package is called "${read}"`);
  }
}

const readers = new Map();

/** What `name` reads: the packages it needs built, and whether a file is one of its own, `common` or not. */
export function readsOf(name) {
  const known = readers.get(name);
  if (known !== undefined) return known;
  const declared = READS[name] ?? [];
  const packages = closure([name, ...declared.filter((read) => byName.has(read))]);
  const patterns = declared.filter((read) => !byName.has(read)).map(patternOf);
  const reads = (path) => {
    const owner = ownerOf(path);
    if (owner?.name === name) return true;
    if (owner !== undefined && packages.has(owner.name) && !isTest(path, owner)) return true;
    return patterns.some((pattern) => pattern.test(path));
  };
  const found = { packages, reads };
  readers.set(name, found);
  return found;
}

let tree;
/** Every file of the commit, with the hash git gives to what it holds. */
const files = () => (tree ??= git('ls-tree', '-r', 'HEAD').split('\n').filter(Boolean).map((line) => ({ hash: line.split(/\s+/u)[2], path: line.slice(line.indexOf('\t') + 1) })));

function hashOf(wanted, extra) {
  const hash = createHash('sha256').update(JSON.stringify([process.version.split('.')[0], extra]));
  for (const file of files()) if (isCommon(file.path) || wanted(file.path)) hash.update(`${file.hash} ${file.path}\n`);
  return hash.digest('hex').slice(0, 20);
}

/** The print of what a package is tested with; `job` tells its jobs apart. */
export const testPrint = (name, job) => hashOf(readsOf(name).reads, job);

/** The print of what a package is built with: the same, without its own tests. */
export const buildPrint = (pkg) => hashOf((path) => readsOf(pkg.name).reads(path) && !(ownerOf(path)?.name === pkg.name && isTest(path, pkg)), 'build');
