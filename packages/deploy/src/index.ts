/**
 * `@fudic/deploy` (SDD-92 §3.7): what every deploy adapter shares. It knows no platform: it says
 * what each file of a group is and which headers it carries; who serves what, and in which format
 * the headers go, is each adapter's.
 */

export type {
  Adapter,
  BuiltApp,
  BuiltPage,
  CommandResult,
  DeployIo,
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
export { adapterFor, adapterPackage, AVAILABLE_TARGETS, importFromProject, installCommand, KNOWN_TARGETS, packageDir, type AdapterLookup } from './adapter-for.js';
export { checkOptions, schemaProblem } from './options.js';
export { appName, deployUnits, type DeployUnits } from './units.js';
export { assetLayout } from './layout.js';
export { headerPlan, headersAt } from './headers.js';
export { readBuiltApp } from './built.js';
export { parseJsonc, stripJsonc } from './jsonc.js';
export { shownPath } from './paths.js';
