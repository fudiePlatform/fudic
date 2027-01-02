// The element comes with no movement.
export const meta = {
  name: 'still',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} does not move`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const actual = await ctx.locate(String(target)).evaluate((element) => getComputedStyle(element).animationName);
  return { pass: actual === 'none', evidence: { expected: 'none', actual } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
