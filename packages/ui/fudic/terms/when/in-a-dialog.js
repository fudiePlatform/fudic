// The page has the element in a modal dialog of its own, called "Around", that is open.
export const meta = {
  name: 'in-a-dialog',
  block: 'when',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `${target} is in an open dialog`,
};

/** Runs in the page. */
const wrap = (host) => {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-label', 'Around');
  host.replaceWith(dialog);
  dialog.append(host);
  dialog.showModal();
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  await ctx.locate(String(target)).evaluate(wrap);
  return { pass: true, evidence: 'in a dialog' };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
