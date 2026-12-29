// The element points to a description, and it holds this text, also when it comes through a slot.
export const meta = {
  name: 'described',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'expected', type: 'string' },
  ],
  describe: ({ target, expected }) => `${target} is described by "${expected}"`,
};

/** Runs in the page. */
const read = (element) => {
  const flat = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.data;
    const inside = node.localName === 'slot' ? node.assignedNodes({ flatten: true }) : (node.shadowRoot ?? node).childNodes;
    return [...inside].map(flat).join('');
  };
  // A field of a form gets it as elements, because some come from the tree of the page.
  const ids = (element.getAttribute('aria-describedby') ?? '').split(/\s+/u).filter(Boolean);
  const found = element.ariaDescribedByElements ?? ids.map((id) => element.getRootNode().getElementById(id)).filter(Boolean);
  return found.map(flat).join(' ').replace(/\s+/gu, ' ').trim();
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, expected }) {
  const element = ctx.locate(String(target));
  if ((await element.count()) === 0) return { pass: false, evidence: { expected: `"${expected}"`, actual: 'not there' } };
  const actual = await element.evaluate(read);
  return { pass: actual === String(expected), evidence: { expected: `"${expected}"`, actual: `"${actual}"` } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
