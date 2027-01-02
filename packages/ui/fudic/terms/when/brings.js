// The page listens to the `search` of the element, and answers it with the one option it is given:
// its `options` are others, as when its server has found them.
export const meta = {
  name: 'brings',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'label', type: 'string' },
  ],
  describe: ({ target, label }) => `the page answers the search of ${target} with "${label}"`,
};

/** Runs in the page. */
const answer = (host, label) => {
  host.addEventListener('search', () => {
    // As its page does: by the place of each prop, after two of the runtime, and a hole is one that does not change.
    const props = [];
    props[4] = [{ value: label.toLowerCase(), label }];
    host.u(props);
  });
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, label }) {
  await ctx.locate(String(target)).evaluate(answer, String(label));
  return { pass: true, evidence: 'answered' };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
