/**
 * Just enough DER (ITU-T X.690) to write the `TBSCertificate` of the development certificate
 * (SDD-90 §3.3, §4.1): no parser and no type the certificate does not use. Every function
 * returns the whole TLV — tag, length and content — so a structure reads as it nests.
 */

/** The length octets: short form below 128, long form (`0x80 | n` and `n` bytes) above. */
export function length(n: number): Uint8Array {
  if (n < 0x80) return Uint8Array.of(n);
  const bytes: number[] = [];
  for (let rest = n; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest % 256);
  return Uint8Array.of(0x80 | bytes.length, ...bytes);
}

/** One TLV: `tag`, the length of `content`, `content`. */
export function tlv(tag: number, content: Uint8Array): Uint8Array {
  return concat([Uint8Array.of(tag), length(content.length), content]);
}

/** The bytes of `parts`, one after another. */
export function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export const sequence = (...items: readonly Uint8Array[]): Uint8Array => tlv(0x30, concat(items));

export const set = (...items: readonly Uint8Array[]): Uint8Array => tlv(0x31, concat(items));

/**
 * A non-negative INTEGER: a small number, or the big-endian bytes of one (a serial number). The
 * minimal form: no leading zero bytes, and one `0x00` when the first bit would make it negative.
 */
export function integer(value: number | Uint8Array): Uint8Array {
  let bytes = typeof value === 'number' ? numberBytes(value) : value;
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start++;
  bytes = bytes.subarray(start);
  if (bytes.length === 0) bytes = Uint8Array.of(0);
  return tlv(0x02, (bytes[0] as number) & 0x80 ? concat([Uint8Array.of(0), bytes]) : bytes);
}

function numberBytes(value: number): Uint8Array {
  const bytes: number[] = [];
  for (let rest = value; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest % 256);
  return Uint8Array.from(bytes);
}

/** An OBJECT IDENTIFIER from its dotted form: `1.2.840.10045.4.3.2`. */
export function oid(dotted: string): Uint8Array {
  const [first = 0, second = 0, ...rest] = dotted.split('.').map(Number);
  const bytes: number[] = [];
  for (const arc of [first * 40 + second, ...rest]) {
    const groups: number[] = [];
    for (let left = arc; ; left = Math.floor(left / 128)) {
      groups.unshift(left % 128);
      if (left < 128) break;
    }
    bytes.push(...groups.map((group, i) => (i < groups.length - 1 ? group | 0x80 : group)));
  }
  return tlv(0x06, Uint8Array.from(bytes));
}

const two = (n: number): string => String(n).padStart(2, '0');

/** A UTCTime, `YYMMDDHHMMSSZ`, to the second: what a certificate valid before 2050 uses (RFC 5280 §4.1.2.5). */
export function utcTime(date: Date): Uint8Array {
  const text =
    two(date.getUTCFullYear() % 100) + two(date.getUTCMonth() + 1) + two(date.getUTCDate()) +
    two(date.getUTCHours()) + two(date.getUTCMinutes()) + two(date.getUTCSeconds()) + 'Z';
  return tlv(0x17, new TextEncoder().encode(text));
}

/** A BIT STRING of whole `bytes`, or with the last `unused` bits not part of it (a `keyUsage`). */
export const bitString = (bytes: Uint8Array, unused = 0): Uint8Array => tlv(0x03, concat([Uint8Array.of(unused), bytes]));

export const octetString = (bytes: Uint8Array): Uint8Array => tlv(0x04, bytes);

export const utf8String = (text: string): Uint8Array => tlv(0x0c, new TextEncoder().encode(text));

export const boolean = (value: boolean): Uint8Array => tlv(0x01, Uint8Array.of(value ? 0xff : 0));

/** `[n] EXPLICIT`: the context-specific constructed tag around a whole TLV. */
export const explicit = (n: number, inner: Uint8Array): Uint8Array => tlv(0xa0 | n, inner);

/** `[n] IMPLICIT` over a primitive: the context-specific tag in place of the type's own (a `GeneralName`). */
export const implicit = (n: number, content: Uint8Array): Uint8Array => tlv(0x80 | n, content);
