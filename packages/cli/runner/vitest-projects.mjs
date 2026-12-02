// Every project's unit tests in ONE vitest (see `src/run.ts`, `runChecks`).
//
// Plain JavaScript and outside `src`: it is started by path, with the workspace's own vitest,
// from `src/` under the tests and from `dist/` once published. One process instead of one per
// project — each vitest pays a second of start-up before its first test — and the projects
// share its workers.
//
// Arguments: the path of vitest's `dist/node.js`, the workspace root, then each project's dir.
// Before them, `--outcomes <file>` has it also write there how each test file did, for the
// history of the pieces (`src/runs.ts`).
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const outcomesFile = argv[0] === '--outcomes' ? argv[1] : undefined;
const [vitestNode, root, ...projects] = outcomesFile === undefined ? argv : argv.slice(2);

/** The names vitest gives the errors of an assertion: its own `expect` and jest-dom's matchers. */
const ASSERTIONS = new Set(['AssertionError', 'JestAssertionError']);

/**
 * `fail` when an assertion said no, `broken` when the test never got to say anything — as
 * `@fudic/testing` counts them for the MCP, so a piece's history reads the same either way.
 */
function verdictOf(errors) {
  const error = errors[0];
  const assertion = ASSERTIONS.has(String(error?.name)) || typeof error?.__vitest_error_context__?.assertionName === 'string';
  return assertion ? 'fail' : 'broken';
}

/** How each test file did: a file that did not load is one broken test. */
const outcomes = {
  onTestRunEnd(testModules) {
    const files = testModules.map((module) => {
      const counts = { file: module.moduleId.replace(/\\/gu, '/'), pass: 0, fail: 0, broken: module.errors().length > 0 ? 1 : 0 };
      for (const test of module.children.allTests()) {
        const result = test.result();
        if (result.state === 'passed') counts.pass++;
        else if (result.state === 'failed') counts[verdictOf(result.errors)]++;
      }
      return counts;
    });
    writeFileSync(outcomesFile, JSON.stringify(files));
  },
};

const { startVitest } = await import(pathToFileURL(vitestNode).href);
const reporters = outcomesFile === undefined ? {} : { reporters: ['default', outcomes] };
const vitest = await startVitest('test', [], { run: true, watch: false, root, projects, ...reporters });
const failed =
  vitest === undefined || vitest.state.getCountOfFailedTests() > 0 || vitest.state.getUnhandledErrors().length > 0;
await vitest?.close();
process.exit(failed ? 1 : 0);
