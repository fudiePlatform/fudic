// What copying in the element leaves in the clipboard.
export const meta = {
  name: 'copies',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'expected', type: 'string' },
  ],
  describe: ({ target, expected }) => `copying in ${target} takes "${expected}"`,
};

/** Runs in the page. */
const copy = (element) => {
  const clipboardData = new DataTransfer();
  element.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, composed: true, cancelable: true }));
  return clipboardData.getData('text/plain');
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, expected }) {
  const actual = await ctx.locate(String(target)).evaluate(copy);
  return { pass: actual === String(expected), evidence: { expected: String(expected), actual } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
