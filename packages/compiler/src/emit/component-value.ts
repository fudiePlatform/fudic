/**
 * What `$value` reads off the tag of a component: the value of its FIELD, the element its author
 * named in `shadowrootreferencetarget`. The host answers `value` and `checked` as the field would. So `<fud-switch @change=@save($value)>` is given a `boolean`, and a text field
 * its `string`, as the native ones are. A `<fieldset>` is the group of its radios, and its value the one chosen.
 *
 * It is read off the child's own template, once, by the build, the check and the editor.
 */

import { bridgeOf, isFormAssociated, isRadio, staticId, valueOf, valueOfTypes, type ComponentValue, type ValueOf } from '../binding/index.js';
import type { ComponentDocument } from '../document/index.js';
import type { ElementNode } from '../html/index.js';
import { walkElements } from './level.js';
import { codeOf, codeOfDocument, type ExtractedCode } from './oxc-code.js';
import { localOf } from './rest.js';
import { componentOf, type ComponentGraph } from './resolve.js';

/** The value of the component `doc` declares, or `undefined` when it has no field of its own. */
export function componentValue(source: string, doc: ComponentDocument, code: () => ExtractedCode = () => codeOfDocument(source, doc)): ValueOf | undefined {
  const { template } = doc;
  if (template === undefined || !isFormAssociated(template)) return undefined;
  const id = bridgeOf(template).bridge?.id;
  let field: ElementNode | undefined;
  walkElements(template.children, (el) => {
    if (id !== undefined && staticId(el) === id) field ??= el;
  });
  if (field === undefined) return undefined;
  const own = valueOf(field.name.toLowerCase() === 'fieldset' ? (radioIn(field) ?? field) : field);
  const value = own.kind === 'dynamic' ? valueOfTypes(typeOfField(field, source, code())) : own;
  if (value.kind !== 'value') return value;
  // The host answers `value` and `checked`. Files and a list of options are read off the field itself:
  // answered by the host, every page with a control would download what only these two need.
  const inside = value.type === 'string[]' || value.type.includes('File');
  return {
    ...value,
    what: `${value.what} in <${doc.name}>`,
    read: inside ? (el) => value.read(`${el}.shadowRoot.getElementById(${JSON.stringify(id)})`) : value.read,
  };
}

/** The first radio of a group. */
function radioIn(group: ElementNode): ElementNode | undefined {
  let radio: ElementNode | undefined;
  walkElements(group.children, (el) => {
    if (isRadio(el)) radio ??= el;
  });
  return radio;
}

/** The type of the prop an `<input type=@type>` takes its `type` from, as written. */
function typeOfField(field: ElementNode, source: string, code: ExtractedCode): string | undefined {
  const type = field.attributes.find((a) => typeof a.name === 'string' && a.name.toLowerCase() === 'type')!;
  const [only, ...more] = type.value;
  if (only?.type !== 'razor-expression' || more.length > 0) return undefined;
  const name = source.slice(only.expr.start, only.expr.end).trim();
  return code.props.find((prop) => localOf(prop) === name)?.type;
}

/** The values of the components of a resolved graph. */
export function graphValue(graph: ComponentGraph): ComponentValue {
  return (tag) => {
    const comp = componentOf(graph, tag);
    return comp === undefined ? undefined : componentValue(comp.source, comp.doc, () => codeOf(comp));
  };
}
