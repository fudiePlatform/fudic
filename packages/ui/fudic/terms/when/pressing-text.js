// The user presses one of the options of a group on its text, and not on the radio.
export const meta = {
  name: 'pressing-text',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'option', type: 'string' },
  ],
  describe: ({ target, option }) => `the user presses the text "${option}" of ${target}`,
};

/** Runs in the page: the middle of the letters of that option. */
const middle = (host, option) => {
  const label = [...host.shadowRoot.querySelectorAll('label')].find((one) => one.textContent.includes(option));
  const texts = document.createTreeWalker(label, NodeFilter.SHOW_TEXT, (node) => (node.data.includes(option) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP));
  const range = document.createRange();
  range.selectNodeContents(texts.nextNode());
  const { x, y, width, height } = range.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2 };
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, option }) {
  const { x, y } = await ctx.locate(String(target)).evaluate(middle, String(option));
  await ctx.act(ctx.page.locator('body'), () => ctx.page.mouse.click(x, y));
  return { pass: true, evidence: `pressed "${option}"` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
