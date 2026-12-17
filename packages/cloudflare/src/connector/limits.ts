/**
 * `deploy.cloudflare` of `fudic.json` (SDD-92 §3.5): the limits of the plan, checked at build. The
 * defaults are the free plans'.
 */

import type { JsonSchema } from '@fudic/deploy';

const MB = 1024 * 1024;

/** The largest file Cloudflare serves from a Worker's static files. */
export const MAX_ASSET_SIZE = 25 * MB;

/** What `deploy.cloudflare.limits` says, in bytes and files. */
export interface CloudflareLimits {
  /** The largest request body: Free and Pro 100 MB, Business 200 MB. */
  readonly body: number;
  /** The largest Worker, compressed: 3 MB free, 10 MB paid. */
  readonly workerSize: number;
  /** The most static files of one version: 20 000 free, 100 000 paid. */
  readonly files: number;
}

export const FREE_LIMITS: CloudflareLimits = { body: 100 * MB, workerSize: 3 * MB, files: 20_000 };

const SIZE_PATTERN = '^\\s*\\d+(\\.\\d+)?\\s*([kKmMgG][bB])?\\s*$';

/** A size: whole bytes, or text with a unit (`"100mb"`). */
const size = (description: string): JsonSchema => ({
  description,
  anyOf: [{ type: 'integer', minimum: 0 }, { type: 'string', pattern: SIZE_PATTERN }],
});

/** The JSON Schema of `deploy.cloudflare`. */
export const SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    limits: {
      type: 'object',
      description: "The plan's limits, checked at build. Absent: the free plans'.",
      additionalProperties: false,
      properties: {
        body: size('The largest request body (Free and Pro "100mb", Business "200mb").'),
        workerSize: size('The largest Worker, compressed (free "3mb", paid "10mb").'),
        files: { type: 'integer', minimum: 1, description: 'The most static files of one version (free 20000, paid 100000).' },
      },
    },
  },
};

const UNITS: Readonly<Record<string, number>> = { kb: 1024, mb: MB, gb: 1024 * MB };

/** A size the schema let through, as bytes. */
export function bytesOf(value: number | string): number {
  if (typeof value === 'number') return value;
  const [, amount, unit] = /^\s*(\d+(?:\.\d+)?)\s*([a-z]{2})?\s*$/iu.exec(value)!;
  return Math.floor(Number(amount) * (unit === undefined ? 1 : UNITS[unit.toLowerCase()]!));
}

/** The limits of `options` (`deploy.cloudflare`, already checked against `SCHEMA`). */
export function limitsOf(options: Readonly<Record<string, unknown>>): CloudflareLimits {
  const limits = (options['limits'] ?? {}) as { readonly body?: number | string; readonly workerSize?: number | string; readonly files?: number };
  return {
    body: limits.body === undefined ? FREE_LIMITS.body : bytesOf(limits.body),
    workerSize: limits.workerSize === undefined ? FREE_LIMITS.workerSize : bytesOf(limits.workerSize),
    files: limits.files ?? FREE_LIMITS.files,
  };
}
