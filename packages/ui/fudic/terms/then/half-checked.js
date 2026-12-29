// The checkbox is neither on nor off, and a screen reader hears it so: only the property of the
// browser says it, and its code writes it on load.
export const meta = {
  name: 'half-checked',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} is neither on nor off`,
};

/** Runs in the page. It waits two seconds for its code at most. */
const read = async (field) => {
  for (let turn = 0; turn < 40 && !field.indeterminate; turn += 1) await new Promise((resolve) => setTimeout(resolve, 50));
  return field.indeterminate ? 'neither' : field.checked ? 'on' : 'off';
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const actual = await ctx.locate(String(target)).evaluate(read);
  return { pass: actual === 'neither', evidence: { expected: 'neither', actual } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
