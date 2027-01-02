// Two elements do not touch: neither is drawn over the other.
export const meta = {
  name: 'apart',
  block: 'then',
  params: [
    { name: 'one', type: 'element' },
    { name: 'other', type: 'element' },
  ],
  describe: ({ one, other }) => `${one} and ${other} are not drawn over each other`,
};

/** Runs in the page: where the letters are, and not the box, which may be wider. */
const drawn = (element) => {
  const range = document.createRange();
  range.selectNodeContents(element);
  const { left, right, top, bottom } = (element.localName === 'button' ? element : range).getBoundingClientRect();
  return { left, right, top, bottom };
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { one, other }) {
  const a = await ctx.locate(String(one)).evaluate(drawn);
  const b = await ctx.locate(String(other)).evaluate(drawn);
  const pass = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
  return { pass, evidence: { expected: 'apart', actual: pass ? 'apart' : 'one over the other' } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
