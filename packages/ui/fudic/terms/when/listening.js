// An <output> of the page counts how many times the element says an event: `close 1`, `close 2`…
export const meta = {
  name: 'listening',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'event', type: 'string' },
  ],
  describe: ({ target, event }) => `the page listens to the ${event} of ${target}`,
};

/** Runs in the page. */
const listen = (host, name) => {
  const said = document.createElement('output');
  let times = 0;
  said.textContent = `${name} 0`;
  host.addEventListener(name, () => {
    times += 1;
    said.textContent = `${name} ${times}`;
  });
  document.body.append(said);
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, event }) {
  await ctx.locate(String(target)).evaluate(listen, String(event));
  return { pass: true, evidence: 'listening' };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
