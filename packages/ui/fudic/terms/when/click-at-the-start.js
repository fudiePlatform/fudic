// The user presses the start of the element, and not its middle, where it may hold a link.
export const meta = {
  name: 'click-at-the-start',
  block: 'when',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `the user presses the start of ${target}`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const element = ctx.locate(String(target));
  const { height } = await element.boundingBox();
  await element.click({ position: { x: 4, y: height / 2 } });
  return { pass: true, evidence: 'pressed' };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
