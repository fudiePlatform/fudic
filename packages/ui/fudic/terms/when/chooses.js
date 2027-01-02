// The user chooses files in the window of the system: `notes.txt 12, photo.png` are a text of 12 bytes and
// a picture that opens. A file with the same name and size is the same file. As the browser does, the
// field is left with this choice alone, and says `input` and `change`.
export const meta = {
  name: 'chooses',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'files', type: 'string' },
  ],
  describe: ({ target, files }) => `the user chooses ${files} in ${target}`,
};

/** Runs in the page. */
const choose = async (host, files) => {
  const types = { txt: 'text/plain', pdf: 'application/pdf', png: 'image/png' };
  const picture = async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 20;
    const pen = canvas.getContext('2d');
    pen.fillStyle = 'rgb(200, 30, 30)';
    pen.fillRect(0, 0, 40, 20);
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  };
  const transfer = new DataTransfer();
  for (const one of files.split(', ')) {
    const [, name, size] = /^(.*?)(?: (\d+))?$/u.exec(one);
    const content = size === undefined ? await picture() : new Uint8Array(Number(size));
    transfer.items.add(new File([content], name, { type: types[name.split('.').at(-1)], lastModified: 1 }));
  }
  const field = host.shadowRoot.querySelector('input');
  field.files = transfer.files;
  field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, files }) {
  const host = ctx.locate(String(target));
  await ctx.act(host, () => host.evaluate(choose, String(files)));
  return { pass: true, evidence: `chose ${files}` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
