// The browser's back button.
export const meta = {
  name: 'back',
  block: 'when',
  params: [],
  describe: () => 'the user goes back',
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx) {
  // Until the document is there, as the person sees it. At `commit` Chrome may still be swapping
  // documents, and a step that asks for the history right then finds no page attached.
  const response = await ctx.page.goBack({ waitUntil: 'domcontentloaded' });
  return { pass: true, evidence: response === null ? 'nothing to go back to, or the same document' : `back to ${new URL(response.url()).pathname}` };
}
