// The page the component lives in. A component's criterion mounts it alone and does not navigate
// (a page or a flow criterion opens its own route): the line documents where the component is
// used, and the evidence says that page was not opened.
export const meta = {
  name: 'route',
  block: 'given',
  params: [{ name: 'path', type: 'token' }],
  describe: ({ path }) => `the component lives in ${path}`,
};

export async function run(_ctx, { path }) {
  return { pass: true, evidence: `mounted alone, not at ${path}` };
}
