// The page gives the element this `id`, for a `<label for>` it has already written.
export const meta = {
  name: 'known-as',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'id', type: 'string' },
  ],
  describe: ({ target, id }) => `${target} has the id "${id}"`,
};

/** Runs in the page. */
const name = (host, id) => {
  host.id = id;
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, id }) {
  await ctx.locate(String(target)).evaluate(name, String(id));
  return { pass: true, evidence: `known as "${id}"` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
