// The element is drawn as a full circle: as wide as high, and round to the middle of each side.
export const meta = {
  name: 'circle',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} is a full circle`,
};

/** Runs in the page: its two sides, and the radius of its corner. */
const drawn = (element) => {
  const { width, height } = element.getBoundingClientRect();
  return { width, height, radius: parseFloat(getComputedStyle(element).borderTopLeftRadius) };
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const { width, height, radius } = await ctx.locate(String(target)).evaluate(drawn);
  return {
    pass: width > 0 && Math.abs(width - height) < 0.5 && radius >= width / 2,
    evidence: { expected: 'a circle', actual: `${width}×${height}, corners of ${radius}` },
  };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
