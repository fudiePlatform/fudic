// What is read in the element, inside its shadow root too, in order and with its spaces as one.
export const meta = {
  name: 'says',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'expected', type: 'string' },
  ],
  describe: ({ target, expected }) => `${target} says "${expected}"`,
};

/** Runs in the page. */
const read = (element) => (element.shadowRoot?.querySelector('[role]') ?? element).innerText.replace(/\s+/gu, ' ').trim();

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, expected }) {
  const actual = await ctx.locate(String(target)).evaluate(read);
  return { pass: actual === String(expected), evidence: { expected: `"${expected}"`, actual: `"${actual}"` } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
