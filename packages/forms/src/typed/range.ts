/**
 * The range checks the typed factories install.
 *
 * All of them skip `null`, and that is the same rule the shipped validators
 * follow: an empty control is `required`'s business. A declared width says what
 * fits, not that something must be there.
 *
 * A violation is a normal validation error — `{ range: 'u8' }` — published where
 * every other error is published. It never truncates and never throws: silently
 * turning 300 into 44 is how a field ends up storing a number nobody typed.
 */

import type { Errors, TypeTag } from '../types.js';
import type { RangeCheck } from './typed.js';

const fail = (tag: TypeTag): Errors => ({ range: tag });

/**
 * What each integer width holds: the `{min}` and `{max}` a text of `range` reads when the error
 * carries only the tag (`messages` of the project, where no field says which type it is).
 */
export const INTEGER_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  u8: [0, 255],
  i8: [-128, 127],
  u16: [0, 65_535],
  i16: [-32_768, 32_767],
  u32: [0, 4_294_967_295],
  i32: [-2_147_483_648, 2_147_483_647],
};

/** The largest magnitude a 32-bit float can hold. */
export const F32_MAX = 3.4028234663852886e38;

export const intRange = (tag: TypeTag): RangeCheck => {
  const [low, high] = INTEGER_RANGES[tag]!;
  return (v) => {
    if (v === null) {
      return null;
    }
    if (typeof v !== 'number' || !Number.isInteger(v) || v < low || v > high) {
      return fail(tag);
    }
    return null;
  };
};

/**
 * Finite and within the magnitude of the declared width. NOT "exactly
 * representable": `0.1` is not a 32-bit float and refusing it would make `f32`
 * useless for a price, which is what it is for.
 */
export const floatRange =
  (tag: TypeTag, limit: number): RangeCheck =>
  (v) => {
    if (v === null) {
      return null;
    }
    if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > limit) {
      return fail(tag);
    }
    return null;
  };

export const typeOf =
  (tag: TypeTag, expected: 'boolean' | 'string'): RangeCheck =>
  (v) => {
    if (v === null) {
      return null;
    }
    return typeof v === expected ? null : fail(tag);
  };

/** A file is a `Blob`: a `File`, or what a drop or a `fetch` gives (SDD-81 §3.6). */
const isFile = (v: unknown): boolean => v instanceof Blob;

export const fileRange: RangeCheck = (v) => (v === null || isFile(v) ? null : fail('file'));

/** A `file[]` is never `null`: nothing chosen is `[]`. */
export const filesRange: RangeCheck = (v) => (Array.isArray(v) && v.every(isFile) ? null : fail('file[]'));

export const dateRange: RangeCheck = (v) => {
  if (v === null) {
    return null;
  }
  return v instanceof Date && !Number.isNaN(v.getTime()) ? null : fail('date');
};
