/** The one encoder of the package: UTF-8 is all `TextEncoder` writes, and it holds no state. */
export const encoder = new TextEncoder();

/**
 * The static HTML of a module, encoded to UTF-8 once, when the module loads.
 *
 * The arrays are shared by every render of the isolate and handed to the stream as they are,
 * without a copy: nothing may modify or transfer them.
 */
export function statics(...pieces: readonly string[]): readonly Uint8Array[] {
  return pieces.map((piece) => encoder.encode(piece));
}
