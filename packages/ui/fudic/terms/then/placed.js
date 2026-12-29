// Where the element is in the window: `top-start`, `center`, `end`… In a page written from right to
// left, `start` is the right.
export const meta = {
  name: 'placed',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'placement', type: 'string' },
  ],
  describe: ({ target, placement }) => `${target} is at the ${placement} of the window`,
};

/** Runs in the page. */
const place = (element) => {
  const box = element.getBoundingClientRect();
  const side = (before, after, names) => (Math.abs(before - after) <= 2 ? '' : names[before < after ? 0 : 1]);
  const row = side(box.top, innerHeight - box.bottom, ['top', 'bottom']);
  const rtl = getComputedStyle(element).direction === 'rtl';
  const column = side(box.left, innerWidth - box.right, rtl ? ['end', 'start'] : ['start', 'end']);
  return [row, column].filter((one) => one !== '').join('-') || 'center';
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, placement }) {
  const actual = await ctx.locate(String(target)).evaluate(place);
  return { pass: actual === String(placement), evidence: { expected: String(placement), actual } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
