// The temporary folder of one test run (finding 130).
//
// Hundreds of tests make a folder with `mkdtemp(join(tmpdir(), 'fudic-…'))`, many with a real
// `vite build` inside, and most never removed it: 9411 of them filled the disk. Rather than
// trusting each test to clean up, every package's Vitest runs this as its `globalSetup`:
//
// - before any worker starts, `TMP`, `TEMP` and `TMPDIR` point at a folder of this run, so
//   `os.tmpdir()` answers it in every worker and in every process a test spawns;
// - after the run, that folder goes, whatever the tests left in it;
// - and the run fails if a `fudic-*` folder appeared in the real temporary folder all the same:
//   something wrote there without asking `os.tmpdir()`, and it would pile up again.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const VARS = ['TMP', 'TEMP', 'TMPDIR'];

/** The `fudic-*` entries of `dir`. */
const fudicEntries = (dir) => new Set(readdirSync(dir).filter((name) => name.startsWith('fudic-')));

/** Set while a run's folder is in place: each Vitest project runs this setup, and only the first owns it. */
const OWNER = 'FUDIC_VITEST_RUN';

export default function setup() {
  // A second project of the same run (finding 131) would take the first one's folder for the real
  // temporary folder, make its own inside, and find it gone when the first one is cleaned up.
  if (process.env[OWNER] !== undefined) return () => {};
  const real = tmpdir();
  const before = fudicEntries(real);
  const saved = Object.fromEntries(VARS.map((name) => [name, process.env[name]]));
  const run = mkdtempSync(join(real, 'vitest-run-'));
  for (const name of VARS) process.env[name] = run;
  process.env[OWNER] = run;

  return () => {
    delete process.env[OWNER];
    for (const name of VARS) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    rmSync(run, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    const leaked = [...fudicEntries(real)].filter((name) => !before.has(name));
    if (leaked.length > 0) {
      // Vitest prints an error thrown here and still exits 0: the exit code is set by hand.
      process.exitCode = 1;
      throw new Error(
        `The run left ${leaked.length} folder(s) in ${real}, outside its own temporary folder: ` +
          `${leaked.slice(0, 5).join(', ')}${leaked.length > 5 ? ', …' : ''}`,
      );
    }
  };
}
