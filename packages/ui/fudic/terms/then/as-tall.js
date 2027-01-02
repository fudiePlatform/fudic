// The element is as tall as when it was `measured`: what is under it has not moved.
export const meta = {
  name: 'as-tall',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} is as tall as it was`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const [before, now] = await ctx
    .locate(String(target))
    .evaluate((element) => [element.dataset.measured, String(element.offsetHeight)]);
  return { pass: before === now, evidence: { expected: `${before}px`, actual: `${now}px` } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
