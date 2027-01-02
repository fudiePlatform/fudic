// The element takes no more than a pixel: nobody sees it, and a screen reader still reads it.
export const meta = {
  name: 'not-seen',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} is not seen`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const box = await ctx.locate(String(target)).boundingBox();
  const actual = box === null ? 'not drawn' : `${box.width}×${box.height}`;
  return { pass: actual === '1×1', evidence: { expected: '1×1', actual } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
