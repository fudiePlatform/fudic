import { project } from '../make.js';
import type { ProjectDiagnostic } from '../types.js';

/** Parameters of `FUD0790`. */
export interface FUD0790Params {
  /** What `fudic add agent` was given; absent when it was given nothing. */
  readonly agent?: string;
  /** The agents it knows, by the name it takes. */
  readonly agents: readonly string[];
}

/** `fudic add agent` with no agent, or one it does not know (finding CLI-20). */
export const FUD0790 = (p: FUD0790Params): ProjectDiagnostic =>
  project(
    'FUD0790',
    'error',
    `${p.agent === undefined ? 'fudic add agent needs the agent to configure' : `fudic add agent does not know "${p.agent}"`}: it writes the MCP file of ${p.agents.join(', ')}`,
  );
