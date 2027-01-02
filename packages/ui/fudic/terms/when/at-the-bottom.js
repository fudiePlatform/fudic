// The page has the element at the end of the window, with nothing under it.
export const meta = {
  name: 'at-the-bottom',
  block: 'when',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} is at the bottom of the window`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  await ctx.locate(String(target)).evaluate((host) => {
    host.style.cssText = 'position: fixed; inset-block-end: 0; inset-inline: 2rem';
  });
  return { pass: true, evidence: 'at the bottom' };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
