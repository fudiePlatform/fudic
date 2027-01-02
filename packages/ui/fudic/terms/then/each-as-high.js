// Every option of a group is as high as this, at least: 44 pixels is what a finger needs.
export const meta = {
  name: 'each-as-high',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'pixels', type: 'number' },
  ],
  describe: ({ target, pixels }) => `each option of ${target} is ${pixels} pixels high or more`,
};

/** Runs in the page. */
const heights = (host) => [...host.shadowRoot.querySelectorAll('label')].map((label) => Math.round(label.getBoundingClientRect().height));

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, pixels }) {
  const all = await ctx.locate(String(target)).evaluate(heights);
  return { pass: all.length > 0 && all.every((one) => one >= Number(pixels)), evidence: { expected: `${pixels}px or more`, actual: all.map((one) => `${one}px`).join(', ') } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
