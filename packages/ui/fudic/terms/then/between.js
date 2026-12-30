// The field of a component is between two of its buttons, in one line.
export const meta = {
  name: 'between',
  block: 'then',
  params: [
    { name: 'target', type: 'element' },
    { name: 'first', type: 'string' },
    { name: 'last', type: 'string' },
  ],
  describe: ({ target, first, last }) => `the field of ${target} is between "${first}" and "${last}"`,
};

/** @type {import('@fudic/terms').Term['run']} */
export async function run(ctx, { target, first, last }) {
  const host = ctx.locate(String(target));
  const boxOf = (name) => host.getByRole('button', { name: String(name) }).boundingBox();
  const [left, field, right] = [await boxOf(first), await host.locator('input').boundingBox(), await boxOf(last)];
  const middle = (box) => box.y + box.height / 2;
  const row = Math.abs(middle(left) - middle(field)) < 2 && Math.abs(middle(right) - middle(field)) < 2;
  const pass = row && left.x + left.width <= field.x + 1 && field.x + field.width <= right.x + 1;
  return { pass, evidence: { expected: 'in the middle', actual: [left, field, right].map((box) => `${box.x}+${box.width}`).join(' ') } };
}

/** @type {import('@fudic/terms').Term['selfTest']} */
export const selfTest = [];
