/**
 * What `mount` says when the component it renders injects something nothing registers (finding
 * 86): in the app an ancestor provides it, and a component mounted alone has no ancestor, so the
 * test has to give it with `providers`. `@fudic/di` only knows the provider's name; which
 * component injects it is in the `@code` of the components the mounted one reaches.
 */

import { codeOfDocument, type ComponentDocument } from '@fudic/compiler';
import { graphOf } from './graph.js';

/** The error `@fudic/di` throws for a provider nothing registers, as text. */
const UNREGISTERED = /^Error: no registration for (.+)$/u;

/** The name a test imports a component by, as the CLI writes it: `x-product` is `XProduct`. */
function importName(tag: string): string {
  return tag
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

/** The first component `file` reaches, itself first, whose `@code` injects `provider`. */
function injector(file: string, tag: string, provider: string): string | undefined {
  const graph = graphOf(file);
  // A mount target is a component, so its entry is a component document.
  const own = { tag, source: graph.entrySource, doc: graph.entry as ComponentDocument };
  return [own, ...graph.components.values()].find((component) =>
    codeOfDocument(component.source, component.doc).di.some((call) => call.kind === 'inject' && call.provider === provider),
  )?.tag;
}

/**
 * `error`, explained when it is a provider nothing registers while `tag` (of `file`) renders;
 * any other error as it is. A class is named by its own name, so the hint builds one; a token's
 * name is not the one it is imported by, so the hint leaves the value to the test.
 */
export function explainUnregistered(error: unknown, file: string, tag: string): unknown {
  const match = UNREGISTERED.exec(String(error));
  if (match === null) return error;
  const provider = match[1]!;
  const by = injector(file, tag, provider);
  const who = by === undefined ? `<${tag}> or a component inside it` : `<${by}>`;
  const use = by === undefined ? '…' : `new ${provider}()`;
  return new Error(
    `mount(<${tag}>): ${who} injects ${provider} and nothing registers it: in the app an ancestor provides it, ` +
      `so the test gives it: mount(${importName(tag)}, { providers: [{ provide: ${provider}, use: () => ${use} }] })`,
    { cause: error },
  );
}
