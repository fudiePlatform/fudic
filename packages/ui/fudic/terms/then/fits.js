// The whole element is inside the window, and nothing in it is cut at the sides.
export const meta = {
  name: 'fits',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `the whole of ${target} is in the window`,
};

/** Runs in the page: what is out of the window, in pixels. */
const outside = (element) => {
  const box = element.getBoundingClientRect();
  const out = Math.max(-box.top, -box.left, box.right - innerWidth, box.bottom - innerHeight, element.scrollWidth - element.clientWidth);
  return box.width === 0 ? 'it is not drawn' : out < 1 ? 'inside' : `${Math.round(out)} pixels out`;
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const actual = await ctx.locate(String(target)).evaluate(outside);
  return { pass: actual === 'inside', evidence: { expected: 'inside', actual } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
