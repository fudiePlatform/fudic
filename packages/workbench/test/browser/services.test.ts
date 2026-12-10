/**
 * Finding 86, against a real Vite and a real browser: a component that injects what only an
 * ancestor provides runs its criteria with `services <group>`, the group its fixture exports. The
 * workbench writes a host that provides it, on the server and in the browser.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { lookInBrowser, renderInBrowser } from '../../src/paint.js';
import type { BenchMessage } from '../../src/protocol.js';
import { runSpecs } from '../../src/run.js';
import { isFailure } from '../../src/types.js';
import { tempProject, type TempProject } from '../helpers/project.js';

let project: TempProject | undefined;

afterEach(() => {
  project?.remove();
  project = undefined;
});

const CART =
  'import { signal } from "@fudic/core";\n\n' +
  '// A component provides it: nothing registers it on its own.\n' +
  'export class Cart {\n  readonly items = signal<string[]>([]);\n\n  add(name: string): void {\n    this.items.set([...this.items(), name]);\n  }\n}\n';

const PRODUCT =
  '@code {\n  import { inject } from "@fudic/di";\n  import { Cart } from "../services/cart";\n\n' +
  '  const { name = "Tea" } = props<{ name?: string }>();\n  const cart = inject(Cart);\n}\n\n' +
  '<app-product>\n  <template shadowrootmode="open">\n    <p>@name</p>\n' +
  '    <button type="button" @click=@cart.add(name)>Add</button>\n    <output>Items: @cart.items().length</output>\n' +
  '  </template>\n</app-product>\n';

const FIXTURE =
  'import { Cart } from "../services/cart";\n\n' +
  'export default {\n  coffee: { name: "Coffee" },\n};\n\n' +
  'export const services = {\n  "one-cart": [{ provide: Cart, use: () => new Cart() }],\n};\n';

const SPEC =
  'component app-product\n\n' +
  'criterion sin-props\n  given\n    services one-cart\n  when\n    click role:button\n  then\n    text output "Items: 1"\n\n' +
  'criterion con-props\n  given\n    props coffee\n    services one-cart\n  then\n    text app-product "Coffee"\n';

describe('a component whose services an ancestor provides (finding 86)', () => {
  it('runs with the group its criterion names, server and browser', async () => {
    project = tempProject('services');
    project.write('src/services/cart.ts', CART);
    project.write('src/components/app-product.fud', PRODUCT);
    project.write('src/components/app-product.fixture.ts', FIXTURE);
    project.write('src/components/app-product.fudspec', SPEC);
    const messages: BenchMessage[] = [];
    const summary = await runSpecs(['src/components/app-product.fudspec'], { root: project.root, workers: 2, onMessage: (m) => messages.push(m) });
    if (isFailure(summary)) throw new Error(summary.diagnostic.message);
    expect(messages.flatMap((m) => (m.type === 'session' ? m.diagnostics : []))).toEqual([]);
    expect(summary.reports.map((r) => [r.id, r.verdict, r.pageErrors])).toEqual([
      ['sin-props', 'pass', []],
      ['con-props', 'pass', []],
    ]);
  }, 180_000);

  // Finding 149: painted out of its .fudspec — fudic_render with engine browser, fudic_look —
  // it gets the group named after the case, or the only one.
  it('paints a case, and looks at every case, with the group its fixture exports', async () => {
    project = tempProject('services-paint');
    project.write('src/services/cart.ts', CART);
    project.write('src/components/app-product.fud', PRODUCT);
    project.write('src/components/app-product.fixture.ts', FIXTURE);
    const component = `${project.root}/src/components/app-product.fud`;
    const rendered = await renderInBrowser({ component, case: 'coffee' });
    expect(rendered).toMatchObject({ kind: 'rendered', errors: [] });
    expect((rendered as { outline: string }).outline).toContain('paragraph: Coffee');
    expect((rendered as { outline: string }).outline).toContain('status: "Items: 0"');
    const looked = await lookInBrowser({ component });
    expect(looked).toMatchObject({ kind: 'looked', painted: [{ name: 'coffee', errors: [], png: expect.any(Buffer) as unknown }] });
  }, 180_000);
});
