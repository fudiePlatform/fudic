/**
 * `fudic-connector-folder`: a deploy connector that publishes to a folder of this machine and
 * serves it with Node. Every member of the contract, in its own file.
 */

import { CONTRACT, type Connector } from '@fudic/deploy';
import { deployUnit } from './deploy.js';
import { SCHEMA, TARGET } from './options.js';
import { prepareUnit } from './prepare.js';
import { previewUnit } from './preview.js';
import { scaffoldPlan } from './scaffold.js';

export const connector: Connector = {
  target: TARGET,
  contract: CONTRACT,
  schema: SCHEMA,
  // The folder gives the server code no modules of its own: nothing to leave as an import,
  // nothing to stand in for in Node.
  external: () => false,
  devAliases: () => Promise.resolve({}),
  prepare: prepareUnit,
  preview: previewUnit,
  deploy: deployUnit,
  scaffold: scaffoldPlan,
};
