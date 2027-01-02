// The page writes the element's label itself, before it: a `<label for>` that points at the tag. A field
// whose label is outside is up as soon as its page loads, and so it is here.
export const meta = {
  name: 'labelled-outside',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'label', type: 'string' },
  ],
  describe: ({ target, label }) => `the page labels ${target} "${label}"`,
};

/** Runs in the page. */
const write = (host, text) => {
  const label = document.createElement('label');
  label.htmlFor = 'labelled';
  label.textContent = text;
  host.id = 'labelled';
  host.before(label);
  host.shadowRoot.querySelector('input, textarea, select')?.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, label }) {
  const host = ctx.locate(String(target));
  await ctx.act(host, () => host.evaluate(write, String(label)));
  return { pass: true, evidence: `labelled "${label}"` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
