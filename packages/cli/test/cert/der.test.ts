/** The DER encoder of the development certificate (SDD-90 §4.1, task 3): each type against known bytes. */

import { describe, expect, it } from 'vitest';
import {
  bitString,
  boolean,
  concat,
  explicit,
  implicit,
  integer,
  length,
  octetString,
  oid,
  sequence,
  set,
  tlv,
  utcTime,
  utf8String,
} from '../../src/cert/der.js';

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');
const bytes = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text.replace(/\s/gu, ''), 'hex'));

describe('length', () => {
  it('short form below 128', () => {
    expect(hex(length(0))).toBe('00');
    expect(hex(length(5))).toBe('05');
    expect(hex(length(127))).toBe('7f');
  });

  it('long form from 128: 0x80 | count, then the bytes', () => {
    expect(hex(length(128))).toBe('8180');
    expect(hex(length(255))).toBe('81ff');
    expect(hex(length(256))).toBe('820100');
    expect(hex(length(65_535))).toBe('82ffff');
    expect(hex(length(65_536))).toBe('83010000');
  });
});

describe('tlv and concat', () => {
  it('a TLV with a one-byte length', () => {
    expect(hex(tlv(0x04, bytes('aabb')))).toBe('0402aabb');
  });

  it('a TLV with a long length keeps all the content', () => {
    const encoded = tlv(0x04, new Uint8Array(300));
    expect(hex(encoded.subarray(0, 4))).toBe('0482012c');
    expect(encoded.length).toBe(304);
  });

  it('concat of nothing, and of several parts in order', () => {
    expect(concat([]).length).toBe(0);
    expect(hex(concat([bytes('01'), new Uint8Array(0), bytes('0203')]))).toBe('010203');
  });
});

describe('sequence and set', () => {
  it('an empty SEQUENCE is 30 00 (basicConstraints with CA:false)', () => {
    expect(hex(sequence())).toBe('3000');
  });

  it('a SEQUENCE and a SET nest their items', () => {
    expect(hex(sequence(integer(1), boolean(true)))).toBe('3006020101' + '0101ff');
    expect(hex(set(integer(2)))).toBe('3103020102');
  });
});

describe('integer', () => {
  it('zero is 02 01 00', () => {
    expect(hex(integer(0))).toBe('020100');
  });

  it('small numbers, minimal', () => {
    expect(hex(integer(2))).toBe('020102');
    expect(hex(integer(127))).toBe('02017f');
    expect(hex(integer(256))).toBe('02020100');
  });

  it('a leading 0x00 when the first bit is set', () => {
    expect(hex(integer(128))).toBe('02020080');
    expect(hex(integer(255))).toBe('020200ff');
  });

  it('bytes: leading zeros dropped, all zeros is zero, the high bit padded', () => {
    expect(hex(integer(bytes('000001')))).toBe('020101');
    expect(hex(integer(bytes('0000')))).toBe('020100');
    expect(hex(integer(new Uint8Array(0)))).toBe('020100');
    expect(hex(integer(bytes('ff00')))).toBe('020300ff00');
  });

  it('a 16-byte serial without the high bit stays 16 bytes', () => {
    const serial = bytes('7f' + '11'.repeat(15));
    expect(hex(integer(serial))).toBe('0210' + hex(serial));
  });
});

describe('oid', () => {
  it('commonName 2.5.4.3', () => {
    expect(hex(oid('2.5.4.3'))).toBe('0603550403');
  });

  it('ecdsa-with-SHA256 1.2.840.10045.4.3.2: arcs over 127 in base 128', () => {
    expect(hex(oid('1.2.840.10045.4.3.2'))).toBe('06082a8648ce3d040302');
  });

  it('serverAuth 1.3.6.1.5.5.7.3.1', () => {
    expect(hex(oid('1.3.6.1.5.5.7.3.1'))).toBe('06082b06010505070301');
  });

  it('an arc of exactly 128 takes two bytes', () => {
    expect(hex(oid('1.2.128'))).toBe('06032a8100');
  });

  it('a missing second arc counts as 0', () => {
    expect(hex(oid('2'))).toBe('060150');
  });
});

describe('utcTime', () => {
  it('YYMMDDHHMMSSZ in UTC, two digits each', () => {
    const encoded = utcTime(new Date(Date.UTC(2026, 0, 2, 3, 4, 5)));
    expect(hex(encoded.subarray(0, 2))).toBe('170d');
    expect(Buffer.from(encoded.subarray(2)).toString('ascii')).toBe('260102030405Z');
  });

  it('the end of a year', () => {
    expect(Buffer.from(utcTime(new Date(Date.UTC(2027, 11, 31, 23, 59, 59))).subarray(2)).toString('ascii')).toBe('271231235959Z');
  });
});

describe('the strings, boolean and the context tags', () => {
  it('BIT STRING: whole bytes, and with unused bits (keyUsage digitalSignature)', () => {
    expect(hex(bitString(bytes('abcd')))).toBe('030300abcd');
    expect(hex(bitString(bytes('80'), 7))).toBe('03020780');
  });

  it('OCTET STRING', () => {
    expect(hex(octetString(bytes('3000')))).toBe('04023000');
  });

  it('UTF8String, by its bytes and not its characters', () => {
    expect(hex(utf8String('localhost'))).toBe('0c09' + Buffer.from('localhost').toString('hex'));
    expect(hex(utf8String('ñ'))).toBe('0c02c3b1');
  });

  it('BOOLEAN true is ff, false is 00', () => {
    expect(hex(boolean(true))).toBe('0101ff');
    expect(hex(boolean(false))).toBe('010100');
  });

  it('[0] and [3] EXPLICIT wrap a whole TLV', () => {
    expect(hex(explicit(0, integer(2)))).toBe('a003020102');
    expect(hex(explicit(3, sequence()))).toBe('a3023000');
  });

  it('[2] and [7] IMPLICIT replace the tag: a dNSName and an iPAddress', () => {
    expect(hex(implicit(2, new TextEncoder().encode('localhost')))).toBe('8209' + Buffer.from('localhost').toString('hex'));
    expect(hex(implicit(7, Uint8Array.of(127, 0, 0, 1)))).toBe('87047f000001');
  });
});
