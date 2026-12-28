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

const snippets = entries.map(({ tag, category, live }) => {
  if (live.kind !== 'example') throw new Error(`contracts: ${tag} has no example`);
  const contract = checker.contract(`${library}/src/components/${category}/${tag}/${tag}.fud`);
  if (contract === undefined) throw new Error(`contracts: ${tag} was not read`);
  return `@snippet ${nameOf(tag)}Code() {
  <pre translate="no"><code>${fudText(live.source.trim())}</code></pre>
}

@snippet ${nameOf(tag)}Contract() {
  <div class="contract" lang="en" translate="no">
${contractMarkup(contract)}
  </div>
}`;
});

const text = `@* Written by contracts.mjs from @fudic/ui: do not edit it, build the app again. *@\n\n${snippets.join('\n\n')}\n`;
if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== text) writeFileSync(OUT, text);
