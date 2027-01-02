// A slider is seen: its handles from the page, and what is filled from what is not. It looks at what is
// painted, because in high contrast the browser draws less than what the styles say.
export const meta = {
  name: 'shows-where-it-is',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `the handles of ${target} and what is filled are told apart`,
};

/** Runs in the page: the points of the picture to look at, from its left and its top. */
const points = (host) => {
  const track = host.shadowRoot.querySelector('[part="track"]').getBoundingClientRect();
  const handle = 12;
  const at = [...host.shadowRoot.querySelectorAll('input:not([hidden])')].map(
    (one) => handle + ((one.value - one.min) / (one.max - one.min)) * (track.width - 2 * handle),
  );
  const middle = track.height / 2;
  const [from, to] = at.length === 1 ? [0, at[0]] : at;
  return {
    page: [track.width - 2, middle - 10],
    filled: [(from + to) / 2, middle],
    left: [(to + track.width) / 2, middle],
    ...Object.fromEntries(at.map((x, one) => [`handle ${one + 1}`, [x, middle - 8]])),
  };
};

/** Runs in the page: how light each point of the picture is. */
const lights = async ([picture, width, where]) => {
  const image = new Image();
  image.src = picture;
  await image.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
  const pen = canvas.getContext('2d');
  pen.drawImage(image, 0, 0);
  const scale = image.width / width;
  const light = ([x, y]) => {
    const rgb = [...pen.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data].slice(0, 3);
    const [r, g, b] = rgb.map((one) => (one / 255 <= 0.04045 ? one / 255 / 12.92 : ((one / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  return Object.fromEntries(Object.entries(where).map(([name, point]) => [name, light(point)]));
};

const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const host = ctx.locate(String(target));
  const track = host.locator('[part="track"]');
  const where = await host.evaluate(points);
  const { width } = await track.boundingBox();
  const picture = `data:image/png;base64,${(await track.screenshot()).toString('base64')}`;
  const { page, filled, left, ...handles } = await ctx.page.evaluate(lights, [picture, width, where]);
  const found = { filled: contrast(filled, left), ...Object.fromEntries(Object.entries(handles).map(([name, one]) => [name, contrast(one, page)])) };
  const actual = Object.entries(found).map(([name, one]) => `${name} ${one.toFixed(2)}`);
  return { pass: Object.values(found).every((one) => one >= 3), evidence: { expected: '3 or more', actual: actual.join(', ') } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
