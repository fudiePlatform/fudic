// The page writes the element's label itself, before it: a `<label for>` that points at the tag.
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
  // In a paragraph, so a criterion can tell it from the label of the element: `p>label`.
  const around = document.createElement('p');
  around.append(label);
  host.before(around);
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, label }) {
  await ctx.locate(String(target)).evaluate(write, String(label));
  return { pass: true, evidence: `labelled "${label}"` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
