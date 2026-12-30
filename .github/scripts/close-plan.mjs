// The jobs of the close workflow. Arguments: the JSON of `pnpm -r ls --json --depth -1`, the
// scope: `all`, or `affected` for the packages the branch changed since its base and the ones that
// depend on them; and `only`, a list of packages separated by commas or spaces (`deploy,
// @fudic/config, example-basic`, `@fudic/` may be left out) that runs those and nothing else —
// not their dependents — to try a change in minutes instead of running what it affects. Writes
// three JSON lists to GITHUB_OUTPUT (the package jobs, the merges of the packages split in parts,
// the end-to-end jobs), each list's count, and `build-filter`: the pnpm filters that build only
// what `only` needs, or nothing for the whole build.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';

/** The slow suites, split across machines: how many parts each. */
const PARTS = { '@fudic/cli': 3, '@fudic/workbench': 3, '@fudic/typecheck': 2 };

/** The end-to-end suites split across machines: the Playwright arguments of each part. */
const E2E_PARTS = {
  '@fudic/example-basic': ['--project=preview --shard=1/2', '--project=preview --shard=2/2', '--project=dev', '--project=nosw', '--project=cloudflare'],
  // On a static host, and on Cloudflare as one group and as a group for each app (SDD-92 criterion 31).
  '@fudic/example-workspace': ['', '--cloudflare=one', '--cloudflare=two'],
  // Two machines a browser, split by test: most of them are in one file.
  web: ['chrome', 'edge', 'firefox', 'webkit'].flatMap((browser) =>
    [1, 2].map((part) => `--project=${browser} --fully-parallel --shard=${part}/2`),
  ),
};

/** The suites of criteria split across machines: how many parts each. Their specs are read from git, so a new one joins. */
const SPEC_PARTS = { '@fudic/ui': 3 };

/**
 * Changed files outside every package that run nothing: documents, the workflows, the agents' own
 * files, and the tutorials' solutions, which no package reads.
 */
const INERT = /^(?:docs\/|\.github\/|\.claude\/|tutorials\/)|\.md$/u;

/** What the branch is measured against: the base of its pull request, or main when there is none. */
const RANGE = process.env['CLOSE_RANGE'] ?? 'origin/main...HEAD';

const [listing, scope = 'all', onlyList = ''] = process.argv.slice(2);
const root = process.cwd();
const slug = (name) => name.replace(/[@/]/gu, '-').replace(/^-/u, '');

// Every package but the root: its test and coverage fan out to all the others, in series.
const workspace = JSON.parse(readFileSync(listing, 'utf8'))
  .map(({ name, path }) => ({ name, dir: relative(root, path).replaceAll('\\', '/') }))
  .filter(({ dir }) => dir !== '')
  .map((pkg) => ({ ...pkg, manifest: JSON.parse(readFileSync(`${pkg.dir}/package.json`, 'utf8')) }));

const asked = onlyList.split(/[\s,]+/u).filter(Boolean);
const chosen = asked.length > 0 ? only(asked) : scope === 'affected' ? affected() : workspace;
// With `only`, the build makes what those packages need and no more: each with its dependencies.
// `web` only builds its apps, which are packages of their own and build by themselves.
const buildFilter = asked.length > 0 ? [...chosen.map(({ name }) => `--filter "${name}..."`), '--filter "!web"'].join(' ') : '';

const packages = [];
const merges = [];
const e2e = [];
for (const { name, dir, manifest } of chosen) {
  const scripts = manifest.scripts ?? {};
  if (scripts['test:e2e'] !== undefined) {
    for (const part of e2eParts(name, dir)) e2e.push({ app: name, ...part });
  }
  const suite = scripts.coverage !== undefined ? 'coverage' : scripts.test !== undefined ? 'test' : null;
  if (suite === null) continue;
  const typecheck = scripts.typecheck !== undefined;
  const parts = suite === 'coverage' ? (PARTS[name] ?? 1) : 1;
  if (parts === 1) {
    packages.push({ name, dir, suite, typecheck, slug: slug(name), part: 0, shard: '', label: name });
    continue;
  }
  for (let part = 1; part <= parts; part++) {
    packages.push({ name, dir, suite, typecheck: typecheck && part === 1, slug: slug(name), part, shard: `${part}/${parts}`, label: `${name} ${part}/${parts}` });
  }
  merges.push({ name, dir, slug: slug(name) });
}

for (const [key, value] of Object.entries({ packages, merges, e2e })) {
  appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${JSON.stringify(value)}\n${key}-count=${value.length}\n`);
}
appendFileSync(process.env.GITHUB_OUTPUT, `build-filter=${buildFilter}\n`);
console.log(`scope ${asked.length > 0 ? 'only' : scope}: ${chosen.map((p) => p.name).join(', ') || 'nothing'}`);

/**
 * The end-to-end jobs of a package: what each one is called, the arguments of its suite, and for the
 * website its browser.
 */
function e2eParts(name, dir) {
  if (SPEC_PARTS[name] !== undefined) {
    const parts = specParts(dir, SPEC_PARTS[name]);
    return parts.map((specs, at) => ({ args: specs.join(' '), browser: '', label: `${name} ${at + 1}/${parts.length}` }));
  }
  return (E2E_PARTS[name] ?? ['']).map((args) => ({
    args,
    browser: name === 'web' ? /--project=(\w+)/u.exec(args)[1] : '',
    label: `${name} ${args.replace('--fully-parallel ', '')}`.trim(),
  }));
}

/** The `.fudspec` of a package in `count` groups with about as many criteria each: the longest first, to the group with fewest. */
function specParts(dir, count) {
  const specs = git('ls-files', '--', `${dir}/*.fudspec`)
    .split('\n')
    .filter(Boolean)
    .map((file) => ({ file: file.slice(dir.length + 1), criteria: readFileSync(file, 'utf8').match(/^criterion /gmu)?.length ?? 0 }))
    .sort((a, b) => b.criteria - a.criteria);
  const parts = Array.from({ length: Math.min(count, specs.length) }, () => ({ files: [], criteria: 0 }));
  for (const { file, criteria } of specs) {
    const least = parts.reduce((a, b) => (b.criteria < a.criteria ? b : a));
    least.files.push(file);
    least.criteria += criteria;
  }
  return parts.map(({ files }) => files);
}

/** The packages `names` names, as written or with `@fudic/` in front; one that names none stops the plan. */
function only(names) {
  return names.map((name) => {
    const pkg = workspace.find((p) => p.name === name || p.name === `@fudic/${name}`);
    if (pkg === undefined) throw new Error(`only: no package of the workspace is called "${name}"`);
    return pkg;
  });
}

/** The packages holding a file changed since the base, and every package that depends on one of them. */
function affected() {
  const changed = execFileSync('git', ['diff', '--name-only', RANGE], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const owner = (file) =>
    workspace.filter(({ dir }) => file.startsWith(`${dir}/`)).sort((a, b) => b.dir.length - a.dir.length)[0];
  const hit = new Set();
  for (const file of changed) {
    const pkg = owner(file);
    if (pkg !== undefined) hit.add(pkg.name);
    else if (file === 'pnpm-lock.yaml') {
      const names = lockfileAffected();
      if (names === undefined) return workspace;
      for (const name of names) hit.add(name);
    }
    // A file of the whole repo (the root manifest, the shared tsconfig, scripts/): everything.
    else if (!INERT.test(file)) return workspace;
  }
  const dependsOn = (pkg) =>
    Object.keys({ ...pkg.manifest.dependencies, ...pkg.manifest.devDependencies, ...pkg.manifest.peerDependencies });
  for (let grown = true; grown; ) {
    grown = false;
    for (const pkg of workspace) {
      if (!hit.has(pkg.name) && dependsOn(pkg).some((dep) => hit.has(dep))) {
        hit.add(pkg.name);
        grown = true;
      }
    }
  }
  return workspace.filter(({ name }) => hit.has(name));
}

/**
 * The packages whose own dependencies the lockfile changed, or `undefined` when it is a matter of
 * everyone: the root's dependencies, the lockfile's settings, or an installed version that stays
 * and resolves to something else. A version that only comes or goes shows in the packages that ask
 * for it, or in the entry of what asks for it.
 */
function lockfileAffected() {
  const [from, to = 'HEAD'] = RANGE.split(/\.{2,3}/u);
  const base = RANGE.includes('...') ? git('merge-base', from, to).trim() : from;
  const before = lockfileEntries(git('show', `${base}:pnpm-lock.yaml`));
  const after = lockfileEntries(git('show', `${to}:pnpm-lock.yaml`));
  const names = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(key) === after.get(key)) continue;
    const [section, entry] = key.split('\n');
    if (section === 'importers') {
      const pkg = workspace.find(({ dir }) => dir === entry);
      if (pkg !== undefined) names.push(pkg.name);
      // A package that is gone affects nobody by itself; the root's own dependencies, everyone.
      else if (entry === '.' || after.has(key)) return undefined;
    } else if (!['packages', 'snapshots'].includes(section) || entry === '' || (before.has(key) && after.has(key))) {
      return undefined;
    }
  }
  return names;
}

/** The text of each entry of a lockfile, by `section\nentry`; what a section says before its first entry is `''`. */
function lockfileEntries(text) {
  const entries = new Map();
  let section = '';
  let key = '\n';
  for (const line of text.split(/\r?\n/u)) {
    if (line === '') continue;
    const top = /^([^\s:]+):/u.exec(line);
    const entry = /^ {2}(\S.*?):(?: \{\})?$/u.exec(line);
    if (top !== null) {
      section = top[1];
      key = `${section}\n`;
      // The line itself says something only when its value is on it (`lockfileVersion: '9.0'`).
      if (line === `${section}:`) continue;
    } else if (entry !== null) key = `${section}\n${entry[1].replace(/^'(.*)'$/u, '$1')}`;
    entries.set(key, `${entries.get(key) ?? ''}${line}\n`);
  }
  return entries;
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}
