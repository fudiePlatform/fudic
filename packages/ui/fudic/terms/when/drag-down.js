// Drags the element that many pixels down, from the middle of its top, and lets it go.
export const meta = {
  name: 'drag-down',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'pixels', type: 'number' },
  ],
  describe: ({ target, pixels }) => `drag ${target} ${pixels} pixels down`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, pixels }) {
  const element = ctx.locate(String(target));
  await element.evaluate((el) => Promise.all(el.getAnimations().map((one) => one.finished)));
  await ctx.act(element, async () => {
    const box = await element.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + 12];
    await ctx.page.mouse.move(x, y);
    await ctx.page.mouse.down();
    await ctx.page.mouse.move(x, y + Number(pixels), { steps: 8 });
    // Held a moment: what decides is how far it is, not how fast it got there.
    await ctx.page.waitForTimeout(150);
    await ctx.page.mouse.up();
  });
  return { pass: true, evidence: `${pixels} pixels down` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
