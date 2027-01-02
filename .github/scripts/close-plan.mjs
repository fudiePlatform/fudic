// The jobs of the close workflow. Arguments: the
// scope: `all`, or `affected` for the packages that read something the branch changed since its base;
// and `only`, a list of packages separated by commas or spaces (`deploy,
// @fudic/config, example-basic`, `@fudic/` may be left out) that runs those and nothing else —
// not their dependents — to try a change in minutes instead of running what it affects. Writes
// three JSON lists to GITHUB_OUTPUT (the package jobs, the merges of the packages split in parts,
// the end-to-end jobs), each list's count, and `build-filter`: the pnpm filters that build only
// what `only` needs, or nothing for the whole build.
//
// With CLOSE_REUSE=true, on a pull request, a job that already passed there with the same print is not
// run again. Each job leaves its mark on passing: a cache of GitHub named after it and its print.
import { appendFileSync, readFileSync } from 'node:fs';
import { git, isCommon, readsOf, testPrint, workspace } from './close-inputs.mjs';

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

/** The packages whose end-to-end suite is their criteria. Their specs are read from git, so a new one joins. */
const SPEC_PACKAGES = new Set(['@fudic/ui']);

/**
 * How many criteria a machine runs, about three minutes of them: one more machine a browser for each so many.
 * GitHub runs about twenty jobs at once, and any other waits: a machine too many delays everything else.
 */
const CRITERIA_PER_MACHINE = 500;

/**
 * How many criteria a machine runs at once. Two is for a person who waits for one; here the whole run
 * counts, and on these machines it ends sooner with four, WebKit's by a third.
 */
const CRITERIA_AT_ONCE = 4;

/** The browsers the criteria run in: the runner's Chrome, and the two Playwright downloads. */
const SPEC_BROWSERS = ['chrome', 'firefox', 'webkit'];

/**
 * Changed files outside every package that run nothing: documents, the workflows, the agents' own
 * files, and the tutorials' solutions, which no package reads.
 */
const INERT = /^(?:docs\/|\.github\/|\.claude\/|tutorials\/)|\.md$/u;

/** What the branch is measured against: the base of its pull request, or main when there is none. */
const RANGE = process.env['CLOSE_RANGE'] ?? 'origin/main...HEAD';

const [scope = 'all', onlyList = ''] = process.argv.slice(2);
const slug = (name) => name.replace(/[@/]/gu, '-').replace(/^-/u, '');

const asked = onlyList.split(/[\s,]+/u).filter(Boolean);
const chosen = asked.length > 0 ? only(asked) : scope === 'affected' ? affected() : workspace;
// With `only`, the build makes what those packages need and no more: each with its dependencies.
// `web` only builds its apps, which are packages of their own and build by themselves.
const buildFilter = asked.length > 0 ? [...chosen.map(({ name }) => `--filter "${name}..."`), '--filter "!web"'].join(' ') : '';

const passed = process.env['CLOSE_REUSE'] === 'true' ? await marks() : new Set();
const markOf = (name, job) => `passed-${slug(name)}-${testPrint(name, job)}`;
const reused = [];

let packages = [];
let merges = [];
let e2e = [];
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

// The parts of a package and their merge are one: all of them passed, or all of them run.
packages = packages.map((job) => ({ ...job, mark: markOf(job.name, `test ${job.shard}`) }));
merges = merges.map((job) => ({ ...job, mark: markOf(job.name, 'merge') }));
const settled = new Set(
  chosen.map(({ name }) => name).filter((name) => [...packages, ...merges].filter((job) => job.name === name).every(({ mark }) => passed.has(mark))),
);
for (const { name, label } of packages) if (settled.has(name)) reused.push(label);
packages = packages.filter(({ name }) => !settled.has(name));
merges = merges.filter(({ name }) => !settled.has(name));
e2e = e2e.map((job) => ({ ...job, mark: markOf(job.app, `e2e ${job.args}`) }));
for (const { label, mark } of e2e) if (passed.has(mark)) reused.push(`e2e ${label}`);
e2e = e2e.filter(({ mark }) => !passed.has(mark));

for (const [key, value] of Object.entries({ packages, merges, e2e })) {
  appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${JSON.stringify(value)}\n${key}-count=${value.length}\n`);
}
appendFileSync(process.env.GITHUB_OUTPUT, `build-filter=${buildFilter}\n`);
console.log(`scope ${asked.length > 0 ? 'only' : scope}: ${chosen.map((p) => p.name).join(', ') || 'nothing'}`);
const summary = `To run: ${packages.length + e2e.length} jobs. Already passed in this pull request, with nothing they read changed: ${reused.length}${reused.length > 0 ? ` (${reused.join(', ')})` : ''}.`;
console.log(summary);
if (process.env['GITHUB_STEP_SUMMARY'] !== undefined) appendFileSync(process.env['GITHUB_STEP_SUMMARY'], `${summary}\n`);

/** The marks the jobs of this pull request left. Not being able to read them runs everything. */
async function marks() {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_REF, GH_TOKEN } = process.env;
  const found = new Set();
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({ ref: GITHUB_REF, key: 'passed-', per_page: '100', page: String(page) });
    const answer = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/caches?${query}`, { headers: { authorization: `Bearer ${GH_TOKEN}` } });
    if (!answer.ok) {
      console.log(`::warning title=Nothing is reused::The marks could not be read: ${answer.status}`);
      return new Set();
    }
    const { actions_caches: caches } = await answer.json();
    // Only of this pull request: what another one says of itself is not taken as good.
    for (const { key, ref } of caches) if (ref === GITHUB_REF) found.add(key);
    if (caches.length < 100) return found;
  }
}

/**
 * The end-to-end jobs of a package: what each one is called, the arguments of its suite, and, for the
 * website and the criteria, its browser.
 */
function e2eParts(name, dir) {
  if (SPEC_PACKAGES.has(name)) {
    const parts = specParts(dir);
    return SPEC_BROWSERS.flatMap((browser) =>
      parts.map((specs, at) => ({ args: `${specs.join(' ')} --browser ${browser} --workers ${CRITERIA_AT_ONCE}`, browser, label: `${name} ${browser} ${at + 1}/${parts.length}` })),
    );
  }
  return (E2E_PARTS[name] ?? ['']).map((args) => ({
    args,
    browser: name === 'web' ? /--project=(\w+)/u.exec(args)[1] : '',
    label: `${name} ${args.replace('--fully-parallel ', '')}`.trim(),
  }));
}

/** The `.fudspec` of a package in groups with about as many criteria each: the longest first, to the group with fewest. */
function specParts(dir) {
  const specs = git('ls-files', '--', `${dir}/*.fudspec`)
    .split('\n')
    .filter(Boolean)
    .map((file) => ({ file: file.slice(dir.length + 1), criteria: readFileSync(file, 'utf8').match(/^criterion /gmu)?.length ?? 0 }))
    .sort((a, b) => b.criteria - a.criteria);
  const count = Math.ceil(specs.reduce((sum, { criteria }) => sum + criteria, 0) / CRITERIA_PER_MACHINE);
  const parts = Array.from({ length: count }, () => ({ files: [], criteria: 0 }));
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

/** The packages that read a file changed since the base. */
function affected() {
  const changed = git('diff', '--name-only', '--no-renames', RANGE).split('\n').filter(Boolean);
  const hit = new Set();
  for (const file of changed) {
    const read = workspace.filter(({ name }) => readsOf(name).reads(file));
    for (const { name } of read) hit.add(name);
    if (file === 'pnpm-lock.yaml') {
      const names = lockfileAffected();
      if (names === undefined) return workspace;
      for (const { name } of workspace) if (names.some((changedOne) => readsOf(name).packages.has(changedOne))) hit.add(name);
    }
    // A file of the whole repo (the root manifest, the shared tsconfig, scripts/, this close): everything.
    else if (isCommon(file) || (read.length === 0 && !INERT.test(file))) return workspace;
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
