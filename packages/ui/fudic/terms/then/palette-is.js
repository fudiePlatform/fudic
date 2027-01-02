// The palette of a component shows this colour, or it is `off`: nobody can open it.
export const meta = {
  name: 'palette-is',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'expected', type: 'string' },
  ],
  describe: ({ target, expected }) => `the palette of ${target} is ${expected}`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, expected }) {
  const palette = ctx.locate(String(target)).locator('input[type=color]');
  const actual = await palette.evaluate((el) => (el.matches(':disabled') ? 'off' : el.dataset.empty === 'true' ? 'empty' : el.value));
  return { pass: actual === String(expected), evidence: { expected: `"${expected}"`, actual: `"${actual}"` } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
