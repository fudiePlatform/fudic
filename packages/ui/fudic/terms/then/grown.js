// The element is taller than when it was `measured`: it has made room for what is in it.
export const meta = {
  name: 'grown',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} is taller than it was`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const [before, now] = await ctx
    .locate(String(target))
    .evaluate((element) => [element.dataset.measured, String(element.offsetHeight)]);
  return { pass: Number(now) > Number(before), evidence: { expected: `more than ${before}px`, actual: `${now}px` } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
