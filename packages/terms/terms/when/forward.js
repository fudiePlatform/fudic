// The browser's forward button.
export const meta = {
  name: 'forward',
  block: 'when',
  params: [],
  describe: () => 'the user goes forward',
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx) {
  // Until the document is there, as the person sees it. At `commit` Chrome may still be swapping
  // documents, and a step that asks for the history right then finds no page attached.
  const response = await ctx.page.goForward({ waitUntil: 'domcontentloaded' });
  return { pass: true, evidence: response === null ? 'nothing to go forward to, or the same document' : `forward to ${new URL(response.url()).pathname}` };
}
