/**
 * The forms of a page that arrive filled, in the modules the server paints with.
 *
 * A form is one per module and the server has one module for every request, so a page that fills
 * one paints with a copy of its own. The page makes it — `fillForm`, from what `load` returned or
 * from a `$set` of its `@code` — and every component it paints asks for it by the form's name
 * (`formIn`), over the writer the request paints into. The author's name is shadowed inside the
 * function that paints, so nothing else of the emit knows there are two.
 *
 * The values go to the browser in the `<head>`, as `fud-forms`: they are there before any script
 * runs, and no node of the page moves. What a component fills is not known yet when the `<head>`
 * goes out: a page with one of those writes the block at the end of its body, with the state.
 */

import type { ElementNode, HtmlContent } from '../html/index.js';
import { API_IMPORT } from './form-fill.js';
import { walkElements } from './level.js';
import { codeOf, codeOfDocument, templateRootsOf, type ExtractedCode, type FillStatement } from './oxc-code.js';
import type { DocumentGraph, ComponentGraph } from './resolve.js';
import type { CodeWriter } from './writer.js';

/** One form of a file: its name here, its name in the project, and the module that has it. */
interface FormName {
  readonly local: string;
  readonly name: string;
  readonly from: string;
}

/** The forms a file paints with: those its `.fudapi` give it, and those it imports from one. */
function formsOf(graph: ComponentGraph, code: ExtractedCode): readonly FormName[] {
  const apis = 'serverApis' in graph ? (graph as DocumentGraph).serverApis : [];
  const out = new Map<string, FormName>();
  for (const { api } of apis) {
    for (const name of api?.forms ?? []) out.set(name, { local: name, name, from: `${API_IMPORT}${api!.id}` });
  }
  const read = code.neutral.filter((s) => s.hoisted && s.from?.startsWith(API_IMPORT) === true);
  for (const { local, imported, from } of code.clientImportSources) {
    if (imported === 'default' || imported === '*') continue;
    if (read.some((s) => s.from === from && new RegExp(`\\b${local}\\b`, 'u').test(s.text))) out.set(local, { local, name: imported, from });
  }
  return [...out.values()];
}

/** The name the module's own form goes by, clear of every name of the author's. */
const shared = (local: string): string => `$${local}`;

/** What the server module of a file needs to paint with the forms of the page. */
export interface PageForms {
  /** The names it calls of `@fudic/forms`. */
  readonly calls: readonly string[];
  /** The imports of the shared forms, at module scope. */
  readonly imports: readonly string[];
  /** Whether the page may arrive with a form filled by this file. */
  readonly fills: boolean;
  /** The forms of the page under the author's names, where the function that paints starts. */
  declare(w: CodeWriter): void;
}

const importOf = (f: FormName): string => `import { ${f.name} as ${shared(f.local)} } from ${JSON.stringify(f.from)};`;

/** A component paints with the forms of the page it is in, and may fill one with its props. */
export function componentForms(graph: ComponentGraph, code: ExtractedCode): PageForms {
  const forms = formsOf(graph, code);
  const filled = new Set(code.fills.map((f) => f.local));
  return {
    calls: [...(forms.length > 0 ? ['formIn'] : []), ...(filled.size > 0 ? ['fillForm'] : [])],
    imports: forms.map(importOf),
    fills: filled.size > 0,
    declare(w) {
      for (const { local, name } of forms) {
        w.line(`${filled.has(local) ? 'let' : 'const'} ${local} = formIn($w, ${JSON.stringify(name)}, ${shared(local)});`);
      }
    },
  };
}

/** A route fills the forms its `load` returns, and those its `@code` gives a value. */
export function routeForms(graph: DocumentGraph, code: ExtractedCode): PageForms {
  const loaded = new Set(graph.serverApis.flatMap(({ api }) => api?.fills ?? []));
  const written = new Set(code.fills.map((f) => f.local));
  const forms = formsOf(graph, code).filter((f) => loaded.has(f.name) || written.has(f.local));
  return {
    calls: forms.length === 0 ? [] : ['fillForm', 'filledForms'],
    imports: forms.map(importOf),
    fills: forms.length > 0,
    declare(w) {
      for (const { local, name } of forms) {
        const start = loaded.has(name) ? fillCall(name, local, `data?.${name}`, false) : shared(local);
        w.line(`${written.has(local) ? 'let' : 'const'} ${local} = ${start};`);
      }
    },
  };
}

const fillCall = (name: string, local: string, value: string, partial: boolean): string =>
  `fillForm($w, ${JSON.stringify(name)}, ${shared(local)}, ${value}${partial ? ', true' : ''})`;

/** A `$set` of the `@code`, as the server runs it. */
export function writeFill(w: CodeWriter, fill: FillStatement): void {
  w.mappedLine({ text: `${fill.local} = ${fillCall(fill.name, fill.local, fill.text, fill.partial)};`, src: fill.at, anchors: [] });
}

/** Whether a component of the page fills a form with its props. */
export const componentsFill = (graph: DocumentGraph): boolean => [...graph.components.values()].some((comp) => codeOf(comp).fills.length > 0);

/** `fud-forms`, where `add` puts it, of a page that fills a form and has something to hydrate. */
export function writeFilledForms(w: CodeWriter, graph: DocumentGraph, add: (block: string) => string): void {
  const secrets = passwordFields(graph);
  w.line(`const $forms = filledForms($w${secrets.length === 0 ? '' : `, ${JSON.stringify(secrets)}`});`);
  w.line(`if ($forms !== null) ${add(`jsonScript('fud-forms', $forms)`)};`);
}

const CONTROL_PATH = /^\(?\s*([A-Za-z_][\w]*)((?:\.[A-Za-z_][\w]*)+)\s*\)?$/u;

/**
 * The fields of the page a password is typed in, by path: `userForm.access.key`. Their value is
 * not painted, and it is not written into the page either.
 */
function passwordFields(graph: DocumentGraph): readonly string[] {
  const out = new Set<string>();
  const read = (source: string, roots: readonly HtmlContent[], code: ExtractedCode): void => {
    walkElements(roots, (el) => {
      if (literal(el, 'type') !== 'password' && literal(el, '.type') !== 'password') return;
      const control = el.attributes.find((a) => a.name === 'control')?.value.find((p) => p.type === 'razor-expression');
      const path = control === undefined ? null : CONTROL_PATH.exec(source.slice(control.expr.start, control.expr.end));
      if (path === null) return;
      const imported = code.clientImportSources.find((i) => i.local === path[1])?.imported ?? path[1]!;
      out.add(`${imported}${path[2]!}`);
    });
  };
  if (graph.entry.type === 'route-document') read(graph.entrySource, templateRootsOf(graph.entry), codeOfDocument(graph.entrySource, graph.entry));
  for (const comp of graph.components.values()) read(comp.source, templateRootsOf(comp.doc), codeOf(comp));
  return [...out].sort();
}

/** The text of an attribute with nothing of `@` in it, in lower case. */
function literal(el: ElementNode, name: string): string | undefined {
  const attr = el.attributes.find((a) => a.name === name);
  if (attr === undefined || !attr.value.every((p) => p.type === 'attribute-text')) return undefined;
  return attr.value.map((p) => (p as { readonly value: string }).value).join('').toLowerCase();
}
