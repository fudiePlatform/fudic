// The user leaves the field of a component with this value: a date, an hour or a colour, as the browser
// keeps it (`2026-12-30`), whatever the picker or the keys were.
export const meta = {
  name: 'writes',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'value', type: 'string' },
  ],
  describe: ({ target, value }) => `the user leaves ${target} in "${value}"`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, value }) {
  const field = ctx.locate(String(target)).locator('input').first();
  await ctx.act(field, () => field.fill(String(value)));
  return { pass: true, evidence: `left in "${value}"` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
