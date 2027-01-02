// The page puts the element in a form of two fields, "Name" and "Email", and an <output> says what
// happened to it: `sent 1`, `sent 2`… or `emptied`.
export const meta = {
  name: 'in-a-form',
  block: 'when',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} is in a form`,
};

/** Runs in the page. */
const wrap = (host) => {
  const form = document.createElement('form');
  const said = document.createElement('output');
  said.textContent = 'nothing yet';
  for (const name of ['Name', 'Email']) {
    const label = document.createElement('label');
    label.append(name, document.createElement('input'));
    form.append(label);
  }
  let sent = 0;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    sent += 1;
    said.textContent = `sent ${sent}`;
  });
  form.addEventListener('reset', () => {
    said.textContent = 'emptied';
  });
  host.replaceWith(form);
  form.append(host);
  document.body.append(said);
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  await ctx.locate(String(target)).evaluate(wrap);
  return { pass: true, evidence: 'in a form' };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
