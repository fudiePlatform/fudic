/**
 * `@fudic/deploy`: what a deploy connector is written with. It knows no platform: it says what each
 * file of a group is and which headers it carries; who serves what, and in which format the
 * headers go, is each connector's. What only fudic itself uses lives in `@fudic/deploy/host`.
 */

export type {
  BuiltApp,
  BuiltPage,
  CommandResult,
  Connector,
  DeployIo,
  DeployOptions,
  DeployResult,
  DeployUnit,
  FileKind,
  HeaderPlan,
  HeaderRule,
  JsonSchema,
  LaidFile,
  Prepared,
  RunningCommand,
  RunningPreview,
  ScaffoldInput,
  ScaffoldPlan,
} from './types.js';
export { CONTRACT } from './contract.js';
export { importFromProject, packageDir } from './connector-for.js';
export { assetLayout } from './layout.js';
export { headerPlan, headersAt } from './headers.js';
export { parseJsonc, stripJsonc } from './jsonc.js';
export { shownPath } from './paths.js';
