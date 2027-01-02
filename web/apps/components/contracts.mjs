// Writes src/snippets/contracts.fud: for each component of @fudic/ui, the code of its example and
// its contract, with the markup `/_guide` shows and the types the editor's hover shows. The build
// runs it first, so the website never says something the library does not.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REPO = new URL('../../../', import.meta.url);
const OUT = fileURLToPath(new URL('src/snippets/contracts.fud', import.meta.url));
const app = fileURLToPath(new URL('.', import.meta.url));
const library = fileURLToPath(new URL('packages/ui', REPO));

const load = (path) => import(new URL(path, REPO).href);
const { catalogOf, contractMarkup, fudText } = await load('packages/vite/dist/catalog.js');
const { nodeLibraryFs } = await load('packages/vite/dist/library.js');
const { createProjectChecker } = await load('packages/typecheck/dist/index.js');

const checker = createProjectChecker({ root: library });
const entries = catalogOf(app, `${app}src/routes`, nodeLibraryFs()).filter((entry) => entry.library === '@fudic/ui');
if (entries.length === 0) throw new Error('contracts: @fudic/ui has no components');

/** `fud-text-field` → `fudTextField`. */
const nameOf = (tag) => tag.replace(/-(\w)/gu, (_, letter) => letter.toUpperCase());

/** What the page of a component shows: a demo of the website, when it has one, or the example of the library. */
const shown = (tag, live) => {
  const demo = `${app}src/components/${tag.replace('fud-', 'demo-')}/${tag.replace('fud-', 'demo-')}.fud`;
  return existsSync(demo) ? readFileSync(demo, 'utf8') : live.source;
};

const snippets = entries.map(({ tag, category, live }) => {
  if (live.kind !== 'example') throw new Error(`contracts: ${tag} has no example`);
  const contract = checker.contract(`${library}/src/components/${category}/${tag}/${tag}.fud`);
  if (contract === undefined) throw new Error(`contracts: ${tag} was not read`);
  return `@snippet ${nameOf(tag)}Code() {
  <pre translate="no"><code>${fudText(shown(tag, live).trim())}</code></pre>
}

@snippet ${nameOf(tag)}Contract() {
  <div class="contract" lang="en" translate="no">
${contractMarkup(contract)}
  </div>
}`;
});

// The `.fudapi` of each demo: its form, its rules and the function that receives it.
for (const [name, demo] of [['signupForm', 'demo-text-field'], ['settingsForm', 'demo-switch'], ['visitForm', 'demo-summary'], ['contactForm', 'demo-textarea'], ['orderForm', 'demo-checkbox'], ['shippingForm', 'demo-radio'], ['planForm', 'demo-cards'], ['reviewForm', 'demo-rating'], ['bookingForm', 'demo-date'], ['addressForm', 'demo-select'], ['tableForm', 'demo-number'], ['filterForm', 'demo-slider'], ['brandForm', 'demo-color'], ['claimForm', 'demo-file'], ['findForm', 'demo-search'], ['codeForm', 'demo-code']]) {
  const api = readFileSync(`${app}src/components/${demo}/${demo}.fudapi`, 'utf8').replaceAll('\r\n', '\n').trim();
  snippets.push(`@snippet ${name}() {\n  <pre translate="no"><code>${fudText(api)}</code></pre>\n}`);
}

const text = `@* Written by contracts.mjs from @fudic/ui: do not edit it, build the app again. *@\n\n${snippets.join('\n\n')}\n`;
if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== text) writeFileSync(OUT, text);
