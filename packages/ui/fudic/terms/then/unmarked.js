// The element has the focus and draws nothing around it: it is there to be read, not to be pressed.
export const meta = {
  name: 'unmarked',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} draws no outline`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const actual = await ctx.locate(String(target)).evaluate((element) => getComputedStyle(element).outlineStyle);
  return { pass: actual === 'none', evidence: { expected: 'none', actual } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
