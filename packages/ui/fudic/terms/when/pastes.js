// A text goes in whole where the focus is: pasted, or filled in by the phone.
export const meta = {
  name: 'pastes',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'text', type: 'string' },
  ],
  describe: ({ target, text }) => `the user pastes "${text}" in ${target}`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, text }) {
  const element = ctx.locate(String(target));
  await ctx.act(element, async () => {
    await element.focus();
    await ctx.page.keyboard.insertText(String(text));
  });
  return { pass: true, evidence: `pasted "${text}"` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
