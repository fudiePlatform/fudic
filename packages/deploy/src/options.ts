/**
 * `deploy.<target>` against its connector's schema (SDD-92 §3.5): what only the connector knows,
 * said with the same `FUD0725` as any other field of `fudic.json`.
 *
 * The schema is read with the part of JSON Schema a connector writes: `type`, `properties`,
 * `required`, `additionalProperties`, `enum`, `pattern`, `minimum` and `anyOf`.
 */

import { CONFIG_FILE, type DeployConfig } from '@fudic/config';
import { FUD0725, type FileDiagnostic } from '@fudic/diagnostics';
import type { JsonSchema } from './types.js';

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function hasType(value: unknown, type: string): boolean {
  switch (type) {
    case 'object':
      return isObject(value);
    case 'array':
      return Array.isArray(value);
    case 'integer':
      return Number.isInteger(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    default:
      return typeof value === type;
  }
}

/** Why `value` at `path` does not fit `schema`, or `undefined` when it does. */
export function schemaProblem(schema: JsonSchema, value: unknown, path: string): string | undefined {
  const anyOf = schema['anyOf'] as readonly JsonSchema[] | undefined;
  if (anyOf !== undefined && anyOf.every((option) => schemaProblem(option, value, path) !== undefined)) {
    return `"${path}" is ${JSON.stringify(value)}, which is none of what it takes`;
  }
  const type = schema['type'] as string | undefined;
  if (type !== undefined && !hasType(value, type)) return `"${path}" must be ${type === 'integer' || type === 'object' ? 'an' : 'a'} ${type}`;
  const options = schema['enum'] as readonly unknown[] | undefined;
  if (options !== undefined && !options.includes(value)) return `"${path}" must be one of ${options.map((o) => JSON.stringify(o)).join(', ')}`;
  const pattern = schema['pattern'] as string | undefined;
  if (pattern !== undefined && typeof value === 'string' && !new RegExp(pattern, 'u').test(value)) {
    return `"${path}" is ${JSON.stringify(value)}, which does not match ${pattern}`;
  }
  const minimum = schema['minimum'] as number | undefined;
  if (minimum !== undefined && typeof value === 'number' && value < minimum) return `"${path}" must be at least ${minimum}`;
  return isObject(value) ? objectProblem(schema, value, path) : undefined;
}

function objectProblem(schema: JsonSchema, value: Record<string, unknown>, path: string): string | undefined {
  const properties = (schema['properties'] ?? {}) as Readonly<Record<string, JsonSchema>>;
  const missing = ((schema['required'] ?? []) as readonly string[]).find((key) => !(key in value));
  if (missing !== undefined) return `"${path}.${missing}" is missing`;
  const additional = schema['additionalProperties'] as JsonSchema | false | undefined;
  for (const [key, field] of Object.entries(value)) {
    const own = properties[key] ?? additional;
    if (own === false) return `"${path}.${key}" is not a key it knows: ${Object.keys(properties).join(', ')}`;
    const problem = own === undefined ? undefined : schemaProblem(own, field, `${path}.${key}`);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

/** `deploy.<target>` of `deploy` against `schema`: nothing, or the `FUD0725` that says what is wrong. */
export function checkOptions(deploy: DeployConfig, schema: JsonSchema): readonly FileDiagnostic[] {
  const problem = schemaProblem(schema, deploy.options, `deploy.${deploy.target}`);
  return problem === undefined ? [] : [FUD0725({ file: CONFIG_FILE, problem: 'deploy', reason: problem })];
}
