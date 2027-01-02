// The user drops files on the element: `notes.txt 12, report.pdf 300`, each with its size in bytes. If
// nobody takes them, the browser leaves them in the field, as it does with a field of its own.
export const meta = {
  name: 'drops',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'files', type: 'string' },
  ],
  describe: ({ target, files }) => `the user drops ${files} on ${target}`,
};

/** Runs in the page. */
const drop = (host, files) => {
  const types = { txt: 'text/plain', pdf: 'application/pdf', png: 'image/png' };
  const dataTransfer = new DataTransfer();
  for (const one of files.split(', ')) {
    const [name, size] = one.split(' ');
    dataTransfer.items.add(new File([new Uint8Array(Number(size))], name, { type: types[name.split('.').at(-1)], lastModified: 1 }));
  }
  const field = host.shadowRoot.querySelector('input');
  const init = { bubbles: true, cancelable: true, composed: true, dataTransfer };
  field.dispatchEvent(new DragEvent('dragenter', init));
  if (!field.dispatchEvent(new DragEvent('drop', init))) return;
  field.files = dataTransfer.files;
  field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, files }) {
  const host = ctx.locate(String(target));
  await ctx.act(host, () => host.evaluate(drop, String(files)));
  return { pass: true, evidence: `dropped ${files}` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
