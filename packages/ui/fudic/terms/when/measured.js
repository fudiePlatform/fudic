// Notes how tall the element is, for `then as-tall`.
export const meta = {
  name: 'measured',
  block: 'when',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} is measured`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const height = await ctx.locate(String(target)).evaluate((element) => {
    element.dataset.measured = String(element.offsetHeight);
    return element.offsetHeight;
  });
  return { pass: true, evidence: `${height}px` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
