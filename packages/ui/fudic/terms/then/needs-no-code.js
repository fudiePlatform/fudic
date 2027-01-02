// The browser downloads no code for this component: it is HTML and CSS, and nothing wakes it up.
export const meta = {
  name: 'needs-no-code',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} downloads no JavaScript`,
};

/** Runs in the page: what a component that wakes up has, its id for it or its class. */
const awake = (host) => host.hasAttribute('data-fud-id') || customElements.get(host.localName) !== undefined;

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const code = await ctx.locate(String(target)).evaluate(awake);
  return { pass: !code, evidence: { expected: 'only HTML and CSS', actual: code ? 'it has code to wake up' : 'only HTML and CSS' } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
