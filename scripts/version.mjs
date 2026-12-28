/**
 * The next version, out of the notes in `.changeset/`:
 *
 *   node scripts/version.mjs            sets the version everywhere and writes CHANGELOG.md
 *   node scripts/version.mjs --notes    prints what CHANGELOG.md says of the current version
 *
 * Changesets works out the number: a `minor` in any note makes it 0.2.0, else it is a patch. The rest
 * is done here because every package has the same version: `changeset version` would write a changelog
 * for each one, most of them empty, and does not know the constants, the tutorials or the extension.
 * It edits files and nothing else; the notes used are deleted.
 */

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHANGELOG = join(ROOT, 'CHANGELOG.md');
const TITLES = { major: 'Major changes', minor: 'Minor changes', patch: 'Patch changes' };

const flag = process.argv[2];
if (flag !== undefined && flag !== '--notes') {
  console.error('usage: node scripts/version.mjs [--notes]');
  process.exit(1);
}

const changelog = readFileSync(CHANGELOG, 'utf8');

if (flag === '--notes') {
  const { version } = JSON.parse(readFileSync(join(ROOT, 'packages/core/package.json'), 'utf8'));
  const section = changelog.split(/^(?=## )/mu).find((part) => part.startsWith(`## ${version}\n`));
  const notes = section?.slice(section.indexOf('\n')).trim();
  if (!notes) {
    console.error(`CHANGELOG.md says nothing of ${version}: node scripts/version.mjs writes it from the notes in .changeset/`);
    process.exit(1);
  }
  console.log(notes);
  process.exit(0);
}

if (!readdirSync(join(ROOT, '.changeset')).some((name) => name.endsWith('.md') && name !== 'README.md')) {
  console.error('there are no notes in .changeset/: write one with `pnpm changeset`');
  process.exit(1);
}
const { changesets, releases } = status();
const version = releases.find(({ name }) => name === '@fudic/core').newVersion;

/** The strongest change a note declares, for any package. */
const kindOf = ({ releases: named }) => Object.keys(TITLES).find((kind) => named.some(({ type }) => type === kind));
/** A note as an item of a list: its other lines go under the first one. */
const itemOf = ({ summary }) => `- ${summary.trim().replaceAll('\n', '\n  ').replaceAll(/^ +$/gmu, '')}`;

const sections = Object.entries(TITLES).flatMap(([kind, title]) => {
  const items = changesets.filter((note) => kindOf(note) === kind).map(itemOf);
  return items.length === 0 ? [] : [`### ${title}\n\n${items.join('\n')}`];
});

execFileSync(process.execPath, [join(ROOT, 'scripts/set-version.mjs'), version], { cwd: ROOT, stdio: 'inherit' });
const first = changelog.search(/^## /mu);
writeFileSync(CHANGELOG, `${changelog.slice(0, first)}## ${version}\n\n${sections.join('\n\n')}\n\n${changelog.slice(first)}`);
for (const { id } of changesets) rmSync(join(ROOT, '.changeset', `${id}.md`));
console.log(`CHANGELOG.md: ${changesets.length} notes`);

/** What `changeset status` works out. It only writes it to a file, named from the root. */
function status() {
  const output = 'node_modules/.changeset-status.json';
  execFileSync('pnpm', ['exec', 'changeset', 'status', `--output=${output}`], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
    shell: process.platform === 'win32',
  });
  const answer = JSON.parse(readFileSync(join(ROOT, output), 'utf8'));
  rmSync(join(ROOT, output));
  return answer;
}
