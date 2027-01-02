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

/** Runs in the page. What was copied is read from the event: Firefox gives it a clipboard of its own, and not the one it is made with. */
const copy = (element) => {
  const event = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, composed: true, cancelable: true });
  element.dispatchEvent(event);
  return event.clipboardData.getData('text/plain');
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, expected }) {
  const actual = await ctx.locate(String(target)).evaluate(copy);
  return { pass: actual === String(expected), evidence: { expected: String(expected), actual } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
