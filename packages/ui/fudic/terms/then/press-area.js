// A finger that lands this far from the middle of the element still presses it, whatever its drawn
// size: 44 by 44 pixels is what a finger needs.
export const meta = {
  name: 'press-area',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'pixels', type: 'number' },
  ],
  describe: ({ target, pixels }) => `${target} answers to a press anywhere in ${pixels}×${pixels} pixels`,
};

/**
 * Runs in the page: the four corners of the square around the middle, and which of them miss. The
 * page gets room around first: against the edge of the window, a corner would be out of it.
 */
const misses = (element, side) => {
  document.body.style.padding = `${side}px`;
  const box = element.getBoundingClientRect();
  const reach = side / 2 - 0.5;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  return [[-1, -1], [1, -1], [-1, 1], [1, 1]]
    .filter(([dx, dy]) => element.getRootNode().elementFromPoint(x + dx * reach, y + dy * reach) !== element)
    .map(([dx, dy]) => `${dy < 0 ? 'top' : 'bottom'} ${dx < 0 ? 'left' : 'right'}`);
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, pixels }) {
  const missed = await ctx.locate(String(target)).evaluate(misses, Number(pixels));
  return { pass: missed.length === 0, evidence: { expected: `${pixels}×${pixels}`, actual: missed.length === 0 ? `${pixels}×${pixels}` : `misses at the ${missed.join(', ')}` } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
