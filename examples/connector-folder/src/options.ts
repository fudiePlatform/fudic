/** What an app may write under `deploy["fudic-connector-folder"]` in `fudic.json`. */

import { resolve } from 'node:path';
import type { DeployUnit, JsonSchema } from '@fudic/deploy';

/** The connector's name: its package's, as `fudic.json` writes it in `deploy.target`. */
export const TARGET = 'fudic-connector-folder';

/** fudic checks the options against it, with `FUD0725`, before the connector sees them. */
export const SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['to'],
  properties: {
    // Where it publishes, relative to the app.
    to: { type: 'string' },
    // The most files a group may have: a limit of the "platform", checked at build.
    maxFiles: { type: 'integer', minimum: 1 },
  },
};

export interface FolderOptions {
  /** Absolute: where the group is published. */
  readonly to: string;
  readonly maxFiles?: number;
}

/** The options of a group: those of its first app, already checked against `SCHEMA`. */
export function optionsOf(unit: DeployUnit): FolderOptions {
  const app = unit.apps[0]!;
  const options = app.deploy?.options ?? {};
  const maxFiles = options['maxFiles'];
  return {
    to: resolve(app.root, String(options['to'])),
    ...(typeof maxFiles === 'number' ? { maxFiles } : {}),
  };
}
