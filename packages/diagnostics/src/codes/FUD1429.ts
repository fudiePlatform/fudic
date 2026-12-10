import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD1429`. */
export interface FUD1429Params {
  readonly tag: string;
  /** Its required props the render was not given. */
  readonly missing: readonly string[];
  /** Whether it has a fixture to paint a case of. */
  readonly fixture: boolean;
}

/**
 * `fudic_render` of a component without a case of its fixture and without some required prop:
 * what it paints is not a state it can be in — an empty title, a price of `NaN` (SDD-78,
 * finding 121).
 */
export const FUD1429 = (p: FUD1429Params): ProjectDiagnostic =>
  project(
    'FUD1429',
    'warning',
    `<${p.tag}> was painted without its required ${p.missing.length === 1 ? 'prop' : 'props'} ${p.missing.join(', ')}: ` +
      `${p.fixture ? 'paint a case of its fixture ("fixture": "base") or ' : ''}give ${p.missing.length === 1 ? 'it' : 'them'} in "props"`,
  );
