// The page has a checkbox of its own before the element, on, with the same name and this value.
export const meta = {
  name: 'beside-a-checked',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'value', type: 'string' },
  ],
  describe: ({ target, value }) => `a checkbox before ${target} is on, with its name and the value "${value}"`,
};

/** Runs in the page. */
const write = (host, value) => {
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = true;
  input.name = host.getAttribute('name');
  input.value = value;
  input.setAttribute('aria-label', value);
  host.before(input);
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, value }) {
  await ctx.locate(String(target)).evaluate(write, String(value));
  return { pass: true, evidence: `beside "${value}"` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
