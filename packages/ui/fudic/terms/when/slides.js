// The user presses the bar of a slider at a part of its way, from 0 to 1, goes to another without letting
// go, and lets go there.
export const meta = {
  name: 'slides',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'from', type: 'number' },
    { name: 'to', type: 'number' },
  ],
  describe: ({ target, from, to }) => `the user slides ${target} from ${from} to ${to} of its way`,
};

/** The middle of a handle is half of it inside the bar, at each end. */
const HALF = 12;

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, from, to }) {
  const { mouse } = ctx.page;
  const track = ctx.locate(String(target)).locator('[part=track]');
  await track.scrollIntoViewIfNeeded();
  const box = await track.boundingBox();
  const at = (part) => box.x + HALF + Number(part) * (box.width - 2 * HALF);
  const y = box.y + box.height / 2;
  await ctx.act(ctx.locate(String(target)), async () => {
    await mouse.move(at(from), y);
    await mouse.down();
    await mouse.move(at(to), y, { steps: 10 });
    await mouse.up();
  });
  return { pass: true, evidence: `slid from ${from} to ${to}` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
