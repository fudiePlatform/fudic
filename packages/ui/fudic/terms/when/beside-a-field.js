// The page has a field of its own before the element, with this text as its `id` and its label.
export const meta = {
  name: 'beside-a-field',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'id', type: 'string' },
  ],
  describe: ({ target, id }) => `${target} is in a page with the field "${id}"`,
};

/** Runs in the page. */
const write = (host, id) => {
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.id = id;
  label.append(id, input);
  host.before(label);
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, id }) {
  await ctx.locate(String(target)).evaluate(write, String(id));
  return { pass: true, evidence: `beside "${id}"` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
