// Nobody gets to the element: it does not take the focus, whoever gives it.
export const meta = {
  name: 'out-of-reach',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} does not take the focus`,
};

/** Runs in the page. */
const takes = (element) => {
  const root = element.getRootNode();
  const before = root.activeElement;
  element.focus();
  const took = root.activeElement === element && before !== element;
  if (took) before?.focus();
  return took;
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const took = await ctx.locate(String(target)).evaluate(takes);
  return { pass: !took, evidence: { expected: 'out of reach', actual: took ? 'it took the focus' : 'out of reach' } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
