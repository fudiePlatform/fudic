/**
 * `@fudic/deploy/host`: what fudic itself uses to drive connectors — finding and loading one, the
 * groups, the app as built, the options checked. It is not part of the contract: a connector does
 * not import it, and it may change without raising `CONTRACT`.
 */

export {
  AVAILABLE_TARGETS,
  connectorFor,
  connectorPackage,
  installCommand,
  KNOWN_TARGETS,
  type ConnectorLookup,
  type ConnectorPackage,
} from './connector-for.js';
export { checkOptions, schemaProblem } from './options.js';
export { appName, deployUnits, type DeployUnits } from './units.js';
export { readBuiltApp } from './built.js';
