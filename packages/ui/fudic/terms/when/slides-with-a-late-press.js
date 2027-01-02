// As `slides`, and in the middle of it the slider is told of a press from before: what the runtime does
// with the ones made while the code of the component was on its way.
export const meta = {
  name: 'slides-with-a-late-press',
  block: 'when',
  params: [
    { name: 'target', type: 'element' },
    { name: 'from', type: 'number' },
    { name: 'to', type: 'number' },
  ],
  describe: ({ target, from, to }) => `the user slides ${target} from ${from} to ${to}, and a press from before is told in the middle`,
};

/** The middle of a handle is half of it inside the bar, at each end. */
const HALF = 12;

/** Runs in the page. */
const tell = (track) => {
  for (const end of track.querySelectorAll('input')) end.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
};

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
    await mouse.move((at(from) + at(to)) / 2, y, { steps: 5 });
    await track.evaluate(tell);
    await mouse.move(at(to), y, { steps: 5 });
    await mouse.up();
  });
  return { pass: true, evidence: `slid from ${from} to ${to}` };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
