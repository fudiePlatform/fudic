// Prints a package's coverage totals on one line, `COVERAGE <package> lines … branches … functions
// … statements …`, and adds it to the job summary. Arguments: the package folder and its name.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const [dir, name] = process.argv.slice(2);
const file = `${dir}/coverage/coverage-summary.json`;
if (!existsSync(file)) {
  console.log(`COVERAGE ${name} no summary`);
  process.exit(0);
}
const { total } = JSON.parse(readFileSync(file, 'utf8'));
const line = `COVERAGE ${name} ${['lines', 'branches', 'functions', 'statements'].map((k) => `${k} ${total[k].pct}`).join(' ')}`;
console.log(line);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
