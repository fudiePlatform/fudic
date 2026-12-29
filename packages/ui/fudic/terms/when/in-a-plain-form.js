// The page puts the element, with the name "field", in a form of its own with the buttons "Send" and
// "Reset". An <output> says what the form sends: `field=ana`, or `nothing` when it sends no value.
export const meta = {
  name: 'in-a-plain-form',
  block: 'when',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} is in a form without fudic`,
};

/** Runs in the page. */
const wrap = (host) => {
  const form = document.createElement('form');
  const said = document.createElement('output');
  said.textContent = 'not sent';
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    said.textContent = [...new FormData(form)].map(([name, value]) => `${name}=${value}`).join(' ') || 'nothing';
  });
  host.setAttribute('name', 'field');
  host.replaceWith(form);
  const send = document.createElement('button');
  send.textContent = 'Send';
  const reset = document.createElement('button');
  reset.type = 'reset';
  reset.textContent = 'Reset';
  form.append(host, send, reset);
  document.body.append(said);
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  await ctx.locate(String(target)).evaluate(wrap);
  return { pass: true, evidence: 'in a form' };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
