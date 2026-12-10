/** A prerendered page served as it is: its nonce token proved by hashes instead (finding 107). */

import { createHash } from 'node:crypto';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { NONCE_TOKEN } from '../src/csp.js';
import { hashSource, staticPage, type StaticPage } from '../src/static-page.js';

const N = `nonce="${NONCE_TOKEN}"`;

/** The hash source of `text` as `node:crypto` computes it: the reference. */
const sha = (text: string): string => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

async function page(html: string): Promise<StaticPage> {
  const out = await staticPage(html);
  expect(out).not.toBeNull();
  return out!;
}

describe('hashSource', () => {
  it('is the sha256 of the UTF-8 text, as a CSP source', async () => {
    expect(await hashSource('a = "ñ";')).toBe(sha('a = "ñ";'));
  });

  it('hashes line breaks as the parser leaves them, \\n', async () => {
    expect(await hashSource('a\r\nb\rc')).toBe(sha('a\nb\nc'));
  });
});

describe('staticPage', () => {
  it('takes the nonce off inline scripts and styles and names them by hash', async () => {
    const out = await page(`<head><script ${N}>theme()</script><style ${N}>p{}</style><style>q{}</style></head>`);
    expect(out.html).toBe('<head><script>theme()</script><style>p{}</style><style>q{}</style></head>');
    expect(out.scripts).toEqual([sha('theme()')]);
    expect(out.styles).toEqual([sha('p{}')]);
    expect(out.imports).toBe(false);
  });

  it('names a repeated element once', async () => {
    const out = await page(`<style ${N}>p{}</style><template shadowrootmode="open"><style ${N}>p{}</style></template>`);
    expect(out.styles).toEqual([sha('p{}')]);
  });

  it('takes the nonce off a module preload and leaves a link without it alone', async () => {
    const out = await page(`<link rel="modulepreload" ${N} href="/a.js"><link rel="icon" href="/i.svg">`);
    expect(out.html).toBe('<link rel="modulepreload" href="/a.js"><link rel="icon" href="/i.svg">');
  });

  it('reads a script as raw text: a tag inside it is not one', async () => {
    // Read as a comment, `<!--` would swallow the style after it, token and all.
    const body = `x = "<style>"; y = '<!--';`;
    const out = await page(`<script ${N}>${body}</script ><style ${N}>p{}</style>`);
    expect(out.scripts).toEqual([sha(body)]);
    expect(out.styles).toEqual([sha('p{}')]);
    expect(out.html).toBe(`<script>${body}</script ><style>p{}</style>`);
  });

  it('leaves a script without the token as it is', async () => {
    const html = '<script type="application/json">{}</script>';
    const out = await page(html);
    expect(out.html).toBe(html);
    expect(out.scripts).toEqual([]);
  });

  it('skips a comment: a `<script` in it starts nothing', async () => {
    const out = await page(`<!-- <script> --><script ${N}>a()</script>`);
    expect(out.html).toBe('<!-- <script> --><script>a()</script>');
    expect(out.scripts).toEqual([sha('a()')]);
  });

  it('changes an external module script for a loader whose hash it names', async () => {
    const out = await page(`<script type="module" ${N} src="/main.js?a=1&amp;b=2" integrity='sha384-x' async></script>`);
    const loader = /^<script>(.*)<\/script>$/u.exec(out.html)![1]!;
    expect(out.scripts).toEqual([sha(loader)]);
    expect(out.imports).toBe(true);
    expect(loader).toContain('"/main.js?a=1&b=2"');
    expect(loader).toContain('s.setAttribute("integrity","sha384-x")');
    expect(loader).not.toContain('nonce');
  });

  it('changes an inline module script for a loader, and names the hash of both', async () => {
    // `fudic:runtime?inline`: the coordinator in the page, importing the runtime's pieces.
    const out = await page(`<script type="module" ${N}>import "/_fudic/h.js";\r\nrun()</script>`);
    const loader = /^<script>(.*)<\/script>$/u.exec(out.html)![1]!;
    expect(out.scripts).toEqual([sha('import "/_fudic/h.js";\nrun()'), sha(loader)]);
    expect(out.imports).toBe(true);
    expect(loader).toContain(JSON.stringify('import "/_fudic/h.js";\nrun()'));
    expect(loader).not.toContain('nonce');
  });

  it('writes no `</script>` inside the loader, whatever the URL', async () => {
    const out = await page(`<script type=module ${N} src="/x</script>.js"></script>`);
    expect(out.html.match(/<\/script>/gu)).toHaveLength(1);
  });

  it('cannot prove a classic external script: null', async () => {
    expect(await staticPage(`<script ${N} src="/legacy.js"></script>`)).toBeNull();
  });

  it('is null while the token is anywhere else, or in an element left open', async () => {
    expect(await staticPage(`<p data-n="${NONCE_TOKEN}"></p>`)).toBeNull();
    expect(await staticPage(`<script ${N}>never closed`)).toBeNull();
  });

  it('gives the same strong ETag to the same page, and another to another', async () => {
    const a = await page(`<script ${N}>a()</script>`);
    const again = await page(`<script ${N}>a()</script>`);
    const b = await page(`<script ${N}>b()</script>`);
    expect(a.etag).toMatch(/^"[A-Za-z0-9_-]{27}"$/u);
    expect(again.etag).toBe(a.etag);
    expect(b.etag).not.toBe(a.etag);
  });
});

/** What a loader does in a document: the script it creates, and the policy it leaves. */
function runLoader(
  loader: string,
  trustedTypes?: { createPolicy: (name: string, rules: Record<string, (t: string) => string>) => unknown },
  existing?: unknown,
) {
  const created: { attrs: Record<string, string>; src?: unknown; text?: unknown; steps: string[] } = { attrs: {}, steps: [] };
  const after: unknown[] = [];
  const script = {
    setAttribute: (name: string, value: string) => {
      created.attrs[name] = value;
      created.steps.push(`attr ${name}`);
    },
    set src(value: unknown) {
      created.src = value;
    },
    set text(value: unknown) {
      created.text = value;
    },
    set async(value: boolean) {
      created.steps.push(`async ${String(value)}`);
    },
  };
  const globals: Record<PropertyKey, unknown> = {
    Symbol,
    document: { createElement: () => script, currentScript: { after: (node: unknown) => after.push(node) } },
    ...(trustedTypes === undefined ? {} : { trustedTypes }),
  };
  globals.globalThis = globals;
  if (existing !== undefined) globals[Symbol.for('fudic.trusted-types')] = existing;
  const context = createContext(globals);
  runInContext(loader, context);
  // Read inside the context: a property the script set on its global, as the runtime would read it.
  const policy: unknown = runInContext('globalThis[Symbol.for("fudic.trusted-types")]', context);
  return { created, inserted: after[0] === script, policy };
}

describe('the loader', () => {
  const loaderOf = async (html: string): Promise<string> => /^<script>(.*)<\/script>$/u.exec((await page(html)).html)![1]!;

  it('creates the script with its attributes and puts it right after itself', async () => {
    const run = runLoader(await loaderOf(`<script type="module" ${N} src="/main.js" crossorigin></script>`));
    expect(run.created.attrs).toEqual({ type: 'module', crossorigin: '' });
    expect(run.created.src).toBe('/main.js');
    expect(run.inserted).toBe(true);
    expect(run.policy).toBeUndefined();
  });

  it('under Trusted Types, makes the fudic policy, leaves it for the runtime and passes the URL through it', async () => {
    const names: string[] = [];
    const run = runLoader(await loaderOf(`<script type="module" ${N} src="/main.js"></script>`), {
      createPolicy: (name, rules) => {
        names.push(name);
        expect(rules.createHTML!('<b>')).toBe('<b>');
        return { createScriptURL: (url: string) => ({ trusted: rules.createScriptURL!(url) }) };
      },
    });
    expect(names).toEqual(['fudic']);
    expect(run.created.src).toEqual({ trusted: '/main.js' });
    expect(run.policy).toBeDefined();
  });

  it('uses the policy already made, and makes no other', async () => {
    const run = runLoader(
      await loaderOf(`<script type="module" ${N} src="/main.js"></script>`),
      {
        createPolicy: () => {
          throw new TypeError('a second fudic policy');
        },
      },
      { createScriptURL: (url: string) => `trusted:${url}` },
    );
    expect(run.created.src).toBe('trusted:/main.js');
  });

  it('where the policy cannot be made, passes the URL as it is', async () => {
    const run = runLoader(await loaderOf(`<script type="module" ${N} src="/main.js"></script>`), {
      createPolicy: () => {
        throw new TypeError('not allowed by trusted-types');
      },
    });
    expect(run.created.src).toBe('/main.js');
  });

  it('creates an inline module with its text, through the policy it makes', async () => {
    const run = runLoader(await loaderOf(`<script type="module" ${N}>run()</script>`), {
      createPolicy: (_name, rules) => ({ createScript: (text: string) => ({ trusted: rules.createScript!(text) }) }),
    });
    expect(run.created.attrs).toEqual({ type: 'module' });
    expect(run.created.text).toEqual({ trusted: 'run()' });
    expect(run.created.src).toBeUndefined();
    expect(run.inserted).toBe(true);
  });

  it('passes the text as it is without Trusted Types, or with a policy that cannot make scripts', async () => {
    expect(runLoader(await loaderOf(`<script type="module" ${N}>run()</script>`)).created.text).toBe('run()');
    // The runtime's own policy, made before any loader ran, only makes HTML and URLs.
    const made = runLoader(await loaderOf(`<script type="module" ${N}>run()</script>`), undefined, { createScriptURL: (u: string) => u });
    expect(made.created.text).toBe('run()');
  });

  it('turns `async` off first, so an `async` the page wrote still wins', async () => {
    expect(runLoader(await loaderOf(`<script type="module" ${N}>run()</script>`)).created.steps).toEqual(['async false', 'attr type']);
    const asked = runLoader(await loaderOf(`<script type="module" ${N} src="/main.js" async></script>`)).created.steps;
    expect(asked).toEqual(['async false', 'attr type', 'attr async']);
  });
});
