// The options of a group are one beside another, all at the same height.
export const meta = {
  name: 'in-a-row',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `the options of ${target} are in a row`,
};

/** Runs in the page. */
const tops = (host) => [...host.shadowRoot.querySelectorAll('label')].map((label) => Math.round(label.getBoundingClientRect().top));

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const all = await ctx.locate(String(target)).evaluate(tops);
  const rows = new Set(all).size;
  return { pass: all.length > 1 && rows === 1, evidence: { expected: 'one row', actual: `${all.length} options in ${rows}` } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
