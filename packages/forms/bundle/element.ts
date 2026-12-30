/**
 * The `element` piece: the base of a control-component, and what it knows of the field inside, that
 * the half without a control (`field-element`) asks too.
 */
export { FudicControlElement, formValueOf } from '../src/element.js';
export { fieldIn, radiosIn } from '../src/field.js';
export { amount, keepOrder, placesOf, rangesOf } from '../src/ranges.js';
