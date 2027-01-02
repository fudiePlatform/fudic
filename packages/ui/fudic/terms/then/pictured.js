// How each file of the element is seen, in order: `picture` when its image is drawn, `icon` when not.
export const meta = {
  name: 'pictured',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'expected', type: 'string' },
  ],
  describe: ({ target, expected }) => `the files of ${target} are seen as "${expected}"`,
};

/** Runs in the page: whether the middle of each picture has a colour, and its icon is out of sight. */
const read = (host) =>
  [...host.shadowRoot.querySelectorAll('canvas')]
    .map((canvas) => {
      const drawn = canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[3] > 0;
      const icon = getComputedStyle(canvas.parentElement.querySelector('fud-icon')).visibility === 'visible';
      return drawn && !icon ? 'picture' : !drawn && icon ? 'icon' : 'both';
    })
    .join(', ');

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, expected }) {
  const host = ctx.locate(String(target));
  let actual = await host.evaluate(read);
  // Opening an image takes a moment.
  for (let turn = 0; turn < 20 && actual !== String(expected); turn += 1) {
    await ctx.page.waitForTimeout(50);
    actual = await host.evaluate(read);
  }
  return { pass: actual === String(expected), evidence: { expected: `"${expected}"`, actual: `"${actual}"` } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
