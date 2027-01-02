/**
 * Interpolation and bindings (SDD-07). Canonical re-export.
 */

export type {
  Binding,
  BindingType,
  AttributeBinding,
  PropertyBinding,
  EventBinding,
  BusBinding,
  RefBinding,
  ControlBinding,
  ErrorBinding,
  MarkerName,
  ClassBinding,
  StyleBinding,
  DelegateBinding,
  SpreadBinding,
  Interpolation,
} from './nodes.js';
export {
  BUS_PREFIX,
  CLASS_PREFIX,
  STYLE_PREFIX,
  DELEGATE_PREFIX,
  EVENT_PREFIX,
  PROPERTY_PREFIX,
  SPREAD_PREFIX,
  REF_NAME,
  CONTROL_NAME,
  FORM_SEND_NAME,
  ERROR_NAME,
  SUMMARY_NAME,
  FIELDS_NAME,
} from './nodes.js';

export { classifyAttribute, interpolate, spreadExpr } from './classify.js';

// The two binding RULES the emit and the editor must decide with the same function
// (BUG-23 §5): the shape of a handler, and the form a value crosses with.
export type { HandlerShape } from './handler.js';
export { handlerShape, unwrapParens } from './handler.js';
export type { Crossing, ComponentDeclaredProps } from './crossing.js';
export { crossing, reactiveNames } from './crossing.js';

// What a `control` binding means on ITS element (decision 109) — the third rule of this kind:
// the semantic pass reports `FUD0592` off it and the emit picks its bind module off it.
export type { ControlTarget, BindFunction, UnsupportedControl } from './control.js';
// Which element speaks for which bound node (decision 130): paired ONCE, for the analyzer that
// reports what cannot be paired and the emit that writes the pairs.
export type { Marker, MarkerKind, MarkerPairing, MarkerProblem } from './markers.js';
export type { BlockVisitor } from './markers.js';
export { pairMarkers, hasFields, isSummaryFields, staticId, walkBlocks } from './markers.js';
// The bridge of a control-component (decision 132): its field and the id the bridge points at,
// for the emit that writes it and the analyzer that reports what cannot be bridged.
export type { Bridge, BridgeProblem, BridgeResult } from './bridge.js';
export { bridgeOf, REFERENCE_TARGET_ATTR } from './bridge.js';
// The options of a shadow root its author writes on the root template, for both roads (SDD-57).
export { shadowOptionsOf, type ShadowOptions } from './shadow-options.js';
// The sheets a component chooses by name on its root template, for the host to check against
// its `fudic.json` and to put in the adopted list.
export type { AdoptedName, AdoptedStylesResult } from './adopt.js';
export { adoptedStylesOf, ADOPTED_STYLESHEETS_ATTR } from './adopt.js';

export {
  controlTarget,
  isRange,
  isRadio,
  isFormAssociated,
  sendsForm,
  targetOfTypes,
  FORM_ASSOCIATED_ATTR,
  CONTROL_PROP,
  valueOf,
  valueOfTypes,
  type ComponentValue,
  type ValueOf,
  type ValueReader,
} from './control.js';
