// Presses the window at a point, whatever is there.
export const meta = {
  name: 'press-at',
  block: 'when',
  params: [
    { name: 'x', type: 'number' },
    { name: 'y', type: 'number' },
  ],
  describe: ({ x, y }) => `press the window at ${x}, ${y}`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { x, y }) {
  await ctx.act(ctx.page.locator('body'), () => ctx.page.mouse.click(Number(x), Number(y)));
  return { pass: true, evidence: `pressed at ${x}, ${y}` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
