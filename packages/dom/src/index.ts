/**
 * Entry point of `@fudic/dom`.
 *
 * The isomorphic node contract of the fudic runtime (SDD-14): `Dom<N>` (the
 * construction surface both adapters share) and `DomClient<N>` (the browser-only
 * surface), the `browserDom` client adapter, the `NS` namespaces, and the
 * hydration `Cursor`. It also hosts the `emit` bus-event primitive
 * (SDD-bus-eventos-hidratacion-dirigida §5.1). The SSR adapter lives in
 * `@fudic/ssr`; the reactive runtime (signal, lifecycle, delegation) lives in
 * `@fudic/core`.
 */

export const VERSION = '0.1.1';

export { NS, type Ns } from './ns.js';
export { type Dom, type DomClient, type LiveProperty, type MovedBlock } from './dom.js';
export { browserDom } from './browser.js';
export { type Cursor, cursorOf } from './cursor.js';
export { emit } from './emit.js';
export { listen, type TakeGesture } from './listen.js';
export { GESTURE_LISTENER } from './listener.js';
export type { BusArgs, BusDetail, BusParam } from './emit.js';
export { type TrustedURL, trustedUrl, isTrustedUrl, safeUrl, guardUrl, INERT_URL, iconUrl } from './url.js';
export { type TrustedHTML, trustedHtml, isTrustedHtml, htmlOf } from './html.js';
export { type AttrsDiff, attrsOf, attrsDiff } from './attrs.js';
export { type ClassDiff, classText, classTokens, classDiff } from './classes.js';
export { styleText, withDeclaration } from './styles.js';
export { escapeText, escapeAttr } from './escape.js';
export {
  type Template,
  type TemplatePart,
  template,
  templateIn,
  templatePart,
  templateOf,
  templateInOf,
} from './template.js';
export { selectDefault } from './select.js';
export { fieldStart } from './field-start.js';
export { POLICY_NAME, TRUSTED_TYPES_NEEDS, trustedHtmlOf, trustedScriptUrlOf } from './trusted.js';
