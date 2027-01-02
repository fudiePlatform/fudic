// What moves in a bar goes from one end to the other: it starts out of it and ends out of it.
export const meta = {
  name: 'crosses',
  block: 'then',
  params: [{ name: 'target', type: 'element' }],
  describe: ({ target }) => `what moves in ${target} goes along all of it`,
};

/** Runs in the page: where it is at the start and at the end, from 0 to 100 of the bar. */
const read = (host) => {
  const part = (name) => host.shadowRoot.querySelector(`[part="${name}"]`);
  const [moving] = part('fill').getAnimations().filter((one) => one.effect.getTiming().iterations === Infinity);
  if (moving === undefined) return [];
  moving.pause();
  const track = part('track').getBoundingClientRect();
  const at = (time) => {
    moving.currentTime = time;
    const fill = part('fill').getBoundingClientRect();
    return [fill.left, fill.right].map((one) => Math.round(((one - track.left) / track.width) * 100));
  };
  return [at(0), at(moving.effect.getTiming().duration - 0.01)];
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target }) {
  const ends = await ctx.locate(String(target)).evaluate(read);
  const left = ends.some(([, right]) => right <= 1);
  const right = ends.some(([start]) => start >= 99);
  return { pass: left && right, evidence: { expected: 'out at both ends', actual: JSON.stringify(ends) } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
