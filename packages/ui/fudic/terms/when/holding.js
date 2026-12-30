// The user presses a button with the mouse, by its accessible name, and does not let go for a while.
export const meta = {
  name: 'holding',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'button', type: 'string' },
    { name: 'milliseconds', type: 'number' },
  ],
  describe: ({ target, button, milliseconds }) => `the user holds "${button}" of ${target} for ${milliseconds} ms`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, button, milliseconds }) {
  const box = await ctx.locate(String(target)).getByRole('button', { name: String(button) }).boundingBox();
  await ctx.act(ctx.page.locator('body'), async () => {
    await ctx.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await ctx.page.mouse.down();
    await ctx.page.waitForTimeout(Number(milliseconds));
    await ctx.page.mouse.up();
  });
  return { pass: true, evidence: `held "${button}"` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
