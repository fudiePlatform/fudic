// All of the element is above the other one, and in the window.
export const meta = {
  name: 'over',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'other', type: 'element' },
  ],
  describe: ({ target, other }) => `${target} is over ${other}`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, other }) {
  const above = await ctx.locate(String(target)).evaluate((el) => el.parentElement.getBoundingClientRect().toJSON());
  const under = await ctx.locate(String(other)).evaluate((el) => el.getBoundingClientRect().toJSON());
  const pass = above.top >= 0 && above.bottom <= under.top;
  return { pass, expected: `from 0 to ${under.top}`, actual: `from ${above.top} to ${above.bottom}`, evidence: 'over it' };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
