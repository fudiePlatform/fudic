// The page finds something wrong in the element, which it says in its `error`.
export const meta = {
  name: 'refused',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'message', type: 'string' },
  ],
  describe: ({ target, message }) => `the page says of ${target} "${message}"`,
};

/** Runs in the page. */
const say = (host, message) => {
  const place = host.shadowRoot.getElementById('said');
  place.textContent = message;
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, message }) {
  await ctx.locate(String(target)).evaluate(say, String(message));
  return { pass: true, evidence: `refused "${message}"` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
