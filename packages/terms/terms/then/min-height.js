// The element is at least this tall: a touch target, a card that must not collapse.
export const meta = {
  name: 'min-height',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'px', type: 'number' },
  ],
  describe: ({ target, px }) => `${target} is at least ${px}px tall`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, px }) {
  const expected = `at least ${px}px`;
  const element = ctx.locate(String(target));
  // An element that is not there has no size: a fail, not a wait.
  if ((await element.count()) === 0) return { pass: false, evidence: { expected, actual: 'not there' } };
  const box = await element.boundingBox();
  if (box === null) return { pass: false, evidence: { expected, actual: 'not rendered' } };
  // Firefox measures a box of 16px as 15.999999: a hundredth of a pixel is nothing anybody sees.
  const height = Math.round(box.height * 100) / 100;
  return { pass: height >= Number(px), evidence: { expected, actual: `${height}px` } };
}
