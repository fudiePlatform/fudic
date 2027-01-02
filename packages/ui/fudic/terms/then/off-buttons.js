// The buttons of a component that are of no use now, by their names: nobody can press them.
export const meta = {
  name: 'off-buttons',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'expected', type: 'string' },
  ],
  describe: ({ target, expected }) => `the buttons of ${target} that are off are "${expected}"`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, expected }) {
  const off = await ctx.locate(String(target)).locator('fud-button').evaluateAll((all) =>
    all.filter((one) => one.closest('[inert]') !== null).map((one) => one.shadowRoot.querySelector('button').getAttribute('aria-label')),
  );
  const actual = off.join(', ');
  return { pass: actual === String(expected), evidence: { expected: `"${expected}"`, actual: `"${actual}"` } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
