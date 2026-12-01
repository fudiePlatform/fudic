/**
 * Snippets, projected (SDD-29 §4.11).
 *
 *     @snippet card(title: string) { … }   →  export function card(title: string): void { … }
 *     <link rel="snippet" href="./ui.fud"> →  import * as $Sn0 from './ui.fud';
 *     @render card("A")                    →  $snippets.card("A");
 *     @render form.card("A")               →  $Sn1.card("A");
 *
 * The editor does NOT expand. It projects the declaration as a function and the call as a
 * call, and then everything the author expects comes from TypeScript itself: the types of the
 * arguments (which §7 delegates to exactly this), the arity, the hover with the full
 * signature, the completion after the namespace dot, and go-to-definition across files.
 * Writing our own checker for any of it would be a second opinion that ages.
 *
 * The signature is copied VERBATIM, so it is the author's text TypeScript reads and the
 * author's text a diagnostic lands on. The body is projected by the same template projector
 * as everything else, which is what gives a tag inside a snippet its contract.
 */

import { freeReferences, type OxcNode, type RenderCallNode, type SnippetDeclNode, type StructuredDocument } from '@fudic/compiler';
import { DIAGNOSTIC_ONLY_CAPS, USER_UNCOLOURED_CAPS } from '../caps.js';
import type { TemplateContext } from './context.js';

/**
 * How a `@render` names what it calls.
 *
 * `undefined` means the bare name: the file declares the snippet itself, or nothing does and
 * TypeScript is about to say so with `TS2304` — which is the shape an undeclared tag takes
 * too (decision 41), and the right one, because both are a name with nothing behind it.
 */
export interface SnippetAliases {
  aliasFor(namespace: string | undefined, name: string): string | undefined;
}

/**
 * Project every declaration of a file as an exported function.
 *
 * At the TOP level of the virtual and not inside `$tpl`, because a consumer imports them:
 * that is the whole mechanism, and a function nested in another is not exportable.
 */
export function emitSnippets(ctx: TemplateContext, doc: StructuredDocument): void {
  if (doc.snippets.length === 0) return;
  // A file that is NOTHING BUT snippets has no scope of its own, so every free name in a
  // body belongs to whoever calls it. Declaring them `any` is what that means in TypeScript,
  // and it is the difference between a snippet file that checks and one that is solid red.
  if (doc.type === 'snippet-document') emitCallerScope(ctx, doc);
  for (const snippet of doc.snippets) emitSnippet(ctx, snippet);
}

function emitSnippet(ctx: TemplateContext, snippet: SnippetDeclNode): void {
  const w = ctx.w;
  w.scaffold('export function ', snippet.keywordSpan);
  // The name is the author's, so renaming it here renames the declaration.
  w.copy(snippet.nameSpan);
  w.scaffold('(');
  // Verbatim: optionals, defaults, unions, destructuring — everything TypeScript allows in a
  // parameter list is allowed here, because the parser that owns the language reads it.
  w.copy(snippet.signature);
  w.scaffold('): void {\n');
  // Unhosted: the body lands wherever it is rendered, so a `slot=` on one of its roots names a
  // slot of a component this file cannot see. The build checks it after the expansion.
  ctx.emitUnhosted(snippet.children);
  w.scaffold('}\n');
  emitNamedForms(ctx, snippet);
}

/** One parameter of a signature, as a call by name sees it. */
interface NamedParam {
  /** `''` for a destructuring pattern, which no argument can name. */
  readonly name: string;
  /** Neither `?` nor a default: a call has to give it. */
  readonly required: boolean;
}

/** The parameters of a signature, from the AST the file's batch registered for it. */
function paramsOf(ctx: TemplateContext, snippet: SnippetDeclNode): readonly NamedParam[] | undefined {
  // `()` registers nothing: there is no list to parse, and it declares no parameter.
  if (snippet.signature.end <= snippet.signature.start) return [];
  const root = ctx.ast?.(snippet.signature);
  const params = root === undefined || Array.isArray(root) ? undefined : (root as OxcNode)['params'];
  if (!Array.isArray(params)) return undefined;
  return (params as readonly OxcNode[]).map((param) => {
    const defaulted = param.type === 'AssignmentPattern';
    const bound = defaulted ? (param['left'] as OxcNode) : param;
    const name = bound.type === 'Identifier' ? String(bound['name']) : '';
    return { name, required: !defaulted && bound['optional'] !== true };
  });
}

/**
 * The forms a call with named arguments is projected onto: `card.$2(a, b, { count, href })`
 * for a call that gives two arguments by position and the rest by name. TypeScript has no
 * named arguments, so each count of positionals gets its own function, whose last parameter is
 * an object with the parameters left: required where the signature requires them, each typed
 * as the signature types it. A call by name then lands every argument on its own parameter, as
 * the expansion binds it, and a skipped one takes its default.
 *
 * A property of the snippet's own function, so the name in the call is still the snippet's:
 * hover and go-to-definition answer for it as for a call by position. The object takes any
 * other key too: a name the snippet does not declare is `FUD0830`'s to say, once.
 */
function emitNamedForms(ctx: TemplateContext, snippet: SnippetDeclNode): void {
  const params = paramsOf(ctx, snippet);
  if (params === undefined) return;
  const type = (i: number): string => `Parameters<typeof ${snippet.name}>[${i}]`;
  for (let k = 0; k <= params.length; k++) {
    const positional = params.slice(0, k).map((_, i) => `$${i}: ${type(i)}, `).join('');
    const named = params
      .map((param, i) => ({ param, i }))
      .slice(k)
      .filter(({ param }) => param.name !== '')
      .map(({ param, i }) => `${param.name}${param.required ? '' : '?'}: ${type(i)}; `)
      .join('');
    ctx.w.scaffold(`${snippet.name}.$${k} = (${positional}$named: { ${named}[key: string]: unknown }): void => {};\n`);
  }
}

/**
 * `declare const x: any;` for every name a snippet file's bodies read and do not declare.
 *
 * A body is markup that lands somewhere else, so its free names are resolved at the point of
 * expansion (§4.7) — in this file they resolve nowhere, and TypeScript would report every one
 * of them as an undefined name. `any` is the honest type for a value this file cannot know,
 * and it costs nothing else: every tag keeps its contract and every parameter keeps its type,
 * because the function's own parameter SHADOWS a module-level declaration of that name.
 *
 * Which is also why the parameters are not filtered out of the list. A name a body reads is
 * either its own parameter — shadowed, so the declaration is never consulted — or a name from
 * the call site, which is exactly what this is for. Telling the two apart would cost a second
 * reading of the signature to change nothing.
 */
function emitCallerScope(ctx: TemplateContext, doc: StructuredDocument): void {
  // Two kinds of name the projection has ALREADY put in scope, and declaring either a second
  // time is `TS2451`: a snippet of this file, which is a function above, and `data`, which
  // every virtual declares. The `$` namespace is the compiler's everywhere (SDD-15 §4.7).
  const declared = new Set(['data', ...doc.snippets.map((s) => s.name)]);
  const free = new Set<string>();
  for (const snippet of doc.snippets) {
    for (const name of freeNamesOf(ctx, snippet)) {
      if (!declared.has(name) && !name.startsWith('$')) free.add(name);
    }
  }
  for (const name of free) ctx.w.scaffold(`declare const ${name}: any;\n`);
}

/** The names a body reads, from the ASTs the file's single batch already produced. */
function freeNamesOf(ctx: TemplateContext, snippet: SnippetDeclNode): readonly string[] {
  const asts = ctx.fragmentsOf(snippet.children);
  return asts.length === 0 ? [] : freeReferences(asts);
}

/**
 * Project a `@render` as the call it is.
 *
 * The namespace and the name are mapped onto the pieces of `$Sn0.card`, so hovering either
 * half answers and go-to-definition on the name opens the declaration in the file that wrote
 * it. A call with named arguments goes to the form of the declaration that takes as many by
 * position, and the names in an object (`emitNamedForms`), so each lands on its parameter.
 */
export function emitRenderCall(ctx: TemplateContext, call: RenderCallNode): void {
  const w = ctx.w;
  const alias = ctx.snippets.aliasFor(call.namespace?.name, call.name);
  if (alias !== undefined) {
    w.projected(alias, call.namespace?.span ?? call.keywordSpan, DIAGNOSTIC_ONLY_CAPS);
    w.scaffold('.');
  }
  // The name's colour is the server's: through `$Sn0.` TypeScript would call it a property.
  w.projected(ctx.source.slice(call.nameSpan.start, call.nameSpan.end), call.nameSpan, USER_UNCOLOURED_CAPS);
  const positional = call.args.filter((arg) => arg.type === 'positional-arg');
  const named = call.args.filter((arg) => arg.type === 'named-arg');
  // By name: the form of the declaration that takes this many positionals and an object.
  if (named.length > 0) w.scaffold(`.$${positional.length}`);
  w.scaffold('(');
  positional.forEach((arg, i) => {
    if (i > 0) w.scaffold(', ');
    w.copy(arg.value);
  });
  if (named.length > 0) {
    w.scaffold(positional.length > 0 ? ', { ' : '{ ');
    named.forEach((arg, i) => {
      if (i > 0) w.scaffold(', ');
      // The author's name: a value of the wrong type is reported on it.
      w.copy(arg.nameSpan);
      w.scaffold(': ');
      w.copy(arg.value);
    });
    w.scaffold(' }');
  }
  w.scaffold(');\n');
}
