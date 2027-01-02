// What the form of the element would send now, by the names of its files: `a.txt, b.png`, or `` with none.
export const meta = {
  name: 'sends-files',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'expected', type: 'string' },
  ],
  describe: ({ target, expected }) => `the form of ${target} sends "${expected}"`,
};

/** Runs in the page. */
const read = (host) => [...new FormData(host.form).values()].map((one) => one.name).join(', ');

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, expected }) {
  const actual = await ctx.locate(String(target)).evaluate(read);
  return { pass: actual === String(expected), evidence: { expected: `"${expected}"`, actual: `"${actual}"` } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
