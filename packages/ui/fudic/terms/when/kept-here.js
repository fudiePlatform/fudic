// The page keeps an event for itself: it calls `preventDefault()` on it, whoever fires it.
export const meta = {
  name: 'kept-here',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'event', type: 'string' },
  ],
  describe: ({ target, event }) => `the page keeps the ${event} of ${target} for itself`,
};

/** Runs in the page. */
const keep = (host, name) => host.addEventListener(name, (event) => event.preventDefault());

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, event }) {
  await ctx.locate(String(target)).evaluate(keep, String(event));
  return { pass: true, evidence: 'kept' };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
