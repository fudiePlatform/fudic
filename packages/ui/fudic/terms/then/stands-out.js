// A bar is told from what is behind it: what is filled from what is not, and its edge from the page.
export const meta = {
  name: 'stands-out',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'ratio', type: 'number' },
  ],
  describe: ({ target, ratio }) => `${target} has a contrast of ${ratio} to 1, in what is filled and in its edge`,
};

/** Runs in the page. */
const read = (host) => {
  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  /** As it is painted, over the white or the black of the browser. */
  const light = (...colours) => {
    for (const colour of colours) {
      pen.fillStyle = colour;
      pen.fillRect(0, 0, 1, 1);
    }
    const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map((one) => (one / 255 <= 0.04045 ? one / 255 / 12.92 : ((one / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const style = (name) => getComputedStyle(host.shadowRoot.querySelector(`[part="${name}"]`));
  const probe = document.body.appendChild(document.createElement('i'));
  probe.style.backgroundColor = 'Canvas';
  const canvas = getComputedStyle(probe).backgroundColor;
  probe.remove();
  const page = light(canvas, getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).backgroundColor);
  const track = light(style('track').backgroundColor);
  return { filled: contrast(light(style('fill').backgroundColor), track), edge: contrast(light(style('track').borderTopColor), page) };
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, ratio }) {
  const { filled, edge } = await ctx.locate(String(target)).evaluate(read);
  return {
    pass: Math.min(filled, edge) >= Number(ratio),
    evidence: { expected: `${ratio} or more`, actual: `filled ${filled.toFixed(2)}, edge ${edge.toFixed(2)}` },
  };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
