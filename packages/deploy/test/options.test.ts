/** SDD-92 §3.5, criterion 11: `deploy.<target>` against its connector's schema, with `FUD0725`. */

import { describe, expect, it } from 'vitest';
import { checkOptions, schemaProblem } from '../src/host.js';
import { deploy } from './helpers.js';

describe('schemaProblem', () => {
  it('a type of each kind, with its article', () => {
    expect(schemaProblem({ type: 'object' }, 1, 'p')).toBe('"p" must be an object');
    expect(schemaProblem({ type: 'object' }, [], 'p')).toBe('"p" must be an object');
    expect(schemaProblem({ type: 'object' }, null, 'p')).toBe('"p" must be an object');
    expect(schemaProblem({ type: 'integer' }, 1.5, 'p')).toBe('"p" must be an integer');
    expect(schemaProblem({ type: 'array' }, {}, 'p')).toBe('"p" must be a array');
    expect(schemaProblem({ type: 'number' }, Number.NaN, 'p')).toBe('"p" must be a number');
    expect(schemaProblem({ type: 'number' }, '1', 'p')).toBe('"p" must be a number');
    expect(schemaProblem({ type: 'string' }, 1, 'p')).toBe('"p" must be a string');
    expect(schemaProblem({ type: 'boolean' }, 'true', 'p')).toBe('"p" must be a boolean');
    for (const [type, value] of [['object', {}], ['integer', 3], ['array', []], ['number', 1.5], ['string', ''], ['boolean', false]] as const) {
      expect(schemaProblem({ type }, value, 'p')).toBeUndefined();
    }
  });

  it('enum, pattern and minimum', () => {
    expect(schemaProblem({ enum: ['a', 1] }, 'b', 'p')).toBe('"p" must be one of "a", 1');
    expect(schemaProblem({ enum: ['a', 1] }, 1, 'p')).toBeUndefined();
    expect(schemaProblem({ pattern: '^\\d+mb$' }, '3gb', 'p')).toBe('"p" is "3gb", which does not match ^\\d+mb$');
    expect(schemaProblem({ pattern: '^\\d+mb$' }, '3mb', 'p')).toBeUndefined();
    // A pattern only reads a string.
    expect(schemaProblem({ pattern: '^x$' }, 3, 'p')).toBeUndefined();
    expect(schemaProblem({ minimum: 1 }, 0, 'p')).toBe('"p" must be at least 1');
    expect(schemaProblem({ minimum: 1 }, 1, 'p')).toBeUndefined();
    expect(schemaProblem({ minimum: 1 }, 'x', 'p')).toBeUndefined();
  });

  it('anyOf: one option that fits is enough', () => {
    const schema = { anyOf: [{ type: 'string', pattern: '^\\d+mb$' }, { type: 'integer', minimum: 0 }] };
    expect(schemaProblem(schema, '10mb', 'p')).toBeUndefined();
    expect(schemaProblem(schema, 10, 'p')).toBeUndefined();
    expect(schemaProblem(schema, true, 'p')).toBe('"p" is true, which is none of what it takes');
  });

  it('an object: required, unknown keys, nested problems, and keys no schema speaks of', () => {
    const schema = {
      type: 'object',
      required: ['limits'],
      additionalProperties: false,
      properties: { limits: { type: 'object', properties: { files: { type: 'integer', minimum: 1 } } } },
    };
    expect(schemaProblem(schema, {}, 'deploy.cf')).toBe('"deploy.cf.limits" is missing');
    expect(schemaProblem(schema, { limits: {}, extra: 1 }, 'deploy.cf')).toBe('"deploy.cf.extra" is not a key it knows: limits');
    expect(schemaProblem(schema, { limits: { files: 0 } }, 'deploy.cf')).toBe('"deploy.cf.limits.files" must be at least 1');
    // `limits` takes any other key: its schema says nothing of `additionalProperties`.
    expect(schemaProblem(schema, { limits: { files: 2, other: 'x' } }, 'deploy.cf')).toBeUndefined();
  });

  it('additionalProperties as a schema checks every key it does not name', () => {
    const schema = { type: 'object', additionalProperties: { type: 'string' } };
    expect(schemaProblem(schema, { a: 'x', b: 2 }, 'p')).toBe('"p.b" must be a string');
    expect(schemaProblem(schema, { a: 'x' }, 'p')).toBeUndefined();
  });
});

describe('checkOptions', () => {
  const SCHEMA = { type: 'object', additionalProperties: false, properties: { limits: { type: 'object' } } };

  it('nothing when deploy.<target> fits', () => {
    expect(checkOptions(deploy('g', 'cloudflare', { limits: {} }), SCHEMA)).toEqual([]);
    expect(checkOptions(deploy('g'), SCHEMA)).toEqual([]);
  });

  it('FUD0725 on fudic.json with the path of what is wrong', () => {
    const found = checkOptions(deploy('g', 'cloudflare', { limit: {} }), SCHEMA);
    expect(found.map((d) => d.code)).toEqual(['FUD0725']);
    expect(found[0]!.message).toContain('deploy.cloudflare.limit');
    expect(found[0]!.file).toBe('fudic.json');
  });
});
