// How much of a progress bar is filled, and from which side.
export const meta = {
  name: 'filled',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'percent', type: 'number' },
    { name: 'side', type: 'string' },
  ],
  describe: ({ target, percent, side }) => `${target} is filled ${percent}% from the ${side}`,
};

/** Runs in the page, with the bar where it is going and not on its way. */
const read = (host) => {
  const part = (name) => host.shadowRoot.querySelector(`[part="${name}"]`);
  for (const one of part('fill').getAnimations()) one.finish();
  const [track, fill] = [part('track'), part('fill')].map((one) => one.getBoundingClientRect());
  const left = Math.max(track.left, fill.left);
  const right = Math.min(track.right, fill.right);
  const percent = Math.round((Math.max(0, right - left) / track.width) * 100);
  return { percent, side: left - track.left <= track.right - right ? 'left' : 'right' };
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, percent, side }) {
  const actual = await ctx.locate(String(target)).evaluate(read);
  // The border of the track takes a pixel at each end.
  const near = Math.abs(actual.percent - Number(percent)) <= 1;
  const from = Number(percent) === 0 || actual.side === side;
  return { pass: near && from, evidence: { expected: `${percent}% from the ${side}`, actual: `${actual.percent}% from the ${actual.side}` } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
