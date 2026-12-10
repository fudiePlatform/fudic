import { file } from '../make.js';
import type { FileDiagnostic, FileInput } from '../types.js';

/** Parameters of `FUD1430`; `file` is the fixture. */
export interface FUD1430Params extends FileInput {
  /** The component's tag. */
  readonly tag: string;
  /** The group asked for by name, when one was. */
  readonly asked?: string;
  /** The case being painted, when one is. */
  readonly case?: string;
  /** The groups its fixture's `services` export has. */
  readonly groups: readonly string[];
}

/**
 * A paint of a component that provides it the services of its fixture's `services` export, and
 * cannot tell which group: the one asked is not there, or there are several and none is named
 * (finding 149).
 */
export const FUD1430 = (p: FUD1430Params): FileDiagnostic =>
  file(
    'FUD1430',
    'error',
    p.asked !== undefined
      ? `the fixture of <${p.tag}> has no services "${p.asked}"; its groups are: ${p.groups.length === 0 ? '(none)' : p.groups.join(', ')}`
      : `the fixture of <${p.tag}> has ${p.groups.length} groups of services and ` +
          `${p.case === undefined ? 'none was given' : `none is named after the case "${p.case}"`}: ` +
          `give one of them (${p.groups.join(', ')})${p.case === undefined ? '' : ', or name one after the case'}`,
    p,
  );
