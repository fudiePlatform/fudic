// The user chooses this colour in the palette of a component, and closes it.
export const meta = {
  name: 'paints',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'colour', type: 'string' },
  ],
  describe: ({ target, colour }) => `the user chooses ${colour} in the palette of ${target}`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, colour }) {
  const palette = ctx.locate(String(target)).locator('input[type=color]');
  await ctx.act(palette, () => palette.fill(String(colour)));
  return { pass: true, evidence: `chose ${colour}` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
