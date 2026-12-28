// What moves inside the element is these CSS properties and no other: `transform` and `opacity` are
// drawn by the graphics card, and any other one makes the page work on every frame.
export const meta = {
  name: 'animates',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'properties', type: 'string' },
  ],
  describe: ({ target, properties }) => `the only thing that moves in ${target} is ${properties}`,
};

/** Runs in the page: the properties of every endless animation of `host`, its shadow included. */
const moving = (host) => {
  const about = new Set(['offset', 'computedOffset', 'easing', 'composite']);
  const running = [host, ...host.shadowRoot.querySelectorAll('*')].flatMap((el) => el.getAnimations({ subtree: true }));
  const endless = running.filter((one) => one.playState === 'running' && one.effect.getTiming().iterations === Infinity);
  const names = endless.flatMap((one) => one.effect.getKeyframes().flatMap((frame) => Object.keys(frame)));
  return [...new Set(names.filter((name) => !about.has(name)))].sort().join(' ');
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, properties }) {
  const actual = await ctx.locate(String(target)).evaluate(moving);
  return { pass: actual === String(properties), evidence: { expected: String(properties), actual: actual === '' ? 'nothing' : actual } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
