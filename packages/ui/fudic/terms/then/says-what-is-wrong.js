// The error of the element is on the page, and its field is described by it. The words are the
// browser's, in its language, so what is asked is that there are some.
export const meta = {
  name: 'says-what-is-wrong',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} says what is wrong`,
};

/** Runs in the page. */
const read = (field) => {
  const described = (field.ariaDescribedByElements ?? []).filter((el) => el.localName === 'fud-error' && el.offsetHeight > 0);
  return described.map((el) => el.textContent.trim()).join(' ');
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const actual = await ctx.locate(String(target)).evaluate(read);
  return { pass: actual !== '', evidence: { expected: 'a message', actual: `"${actual}"` } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
