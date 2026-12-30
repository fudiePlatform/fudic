// Deletes from this machine what a package does not read, before its tests: one that reads something
// close-inputs.mjs does not say fails here, and is never skipped by mistake later. The manifests stay:
// pnpm finds the packages by them. Argument: the package.
import { rmSync } from 'node:fs';
import { git, isCommon, ownerOf, readsOf } from './close-inputs.mjs';

const { packages, reads } = readsOf(process.argv[2]);

const unread = git('ls-files', '-z').split('\0').filter((path) => path !== '' && !path.endsWith('package.json') && !isCommon(path) && !reads(path));
for (const path of unread) rmSync(path, { force: true });

// What the build left in the packages it has nothing to do with.
const built = git('ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory')
  .split('\0')
  .filter((path) => path !== '' && !path.includes('node_modules/') && !packages.has(ownerOf(path)?.name) && !reads(path));
for (const path of built) rmSync(path, { recursive: true, force: true });

console.log(`${process.argv[2]}: ${unread.length} files and ${built.length} outputs it does not read, deleted`);
