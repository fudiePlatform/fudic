// The sides of the window the element is against, in this order: `top right bottom left`, or `none`.
export const meta = {
  name: 'touches',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'sides', type: 'string' },
  ],
  describe: ({ target, sides }) => `the sides of the window ${target} is against: ${sides}`,
};

/** Runs in the page. */
const against = (element) => {
  const box = element.getBoundingClientRect();
  const gaps = { top: box.top, right: innerWidth - box.right, bottom: innerHeight - box.bottom, left: box.left };
  return Object.keys(gaps).filter((side) => Math.abs(gaps[side]) < 1).join(' ') || 'none';
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, sides }) {
  const actual = await ctx.locate(String(target)).evaluate(against);
  return { pass: actual === String(sides), evidence: { expected: String(sides), actual } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
