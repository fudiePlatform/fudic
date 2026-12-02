/**
 * The strategy of a route (SDD-20 §4.8). It is declared IN THE ROUTE — making 100 routes
 * converge on one config file is how a build config becomes a merge conflict — on the `load`
 * line of its `.fudapi` (SDD-60 §3.4), which the build reads with the parser of `@fudic/api`
 * and never runs.
 */

import type { LoadDecl } from '@fudic/api';
import { type CachePolicy, type RouteMode } from '@fudic/transport';

export interface StrategyDecl {
  readonly mode?: RouteMode;
  readonly data?: { readonly ttl?: string; readonly policy?: CachePolicy };
  readonly page?: { readonly cache?: 'never' | 'persist'; readonly ttl?: string };
}

export interface StrategyAnalysis {
  /** Whether the route declared its mode — the route is then the authority over `defaults`. */
  readonly declared: boolean;
  readonly strategy: StrategyDecl;
}

export const NO_STRATEGY: StrategyAnalysis = { declared: false, strategy: {} };

/**
 * The strategy a route's `.fudapi` declares on its `load` line (SDD-60 §3.4, §4.5), already
 * checked by the parser (`FUD1074`), so it says nothing of its own. Without a mode on the line, the
 * route declares no mode.
 */
export function strategyOfLoad(load: LoadDecl | undefined): StrategyAnalysis {
  if (load === undefined) return NO_STRATEGY;
  const data = {
    ...(load.ttl !== undefined ? { ttl: load.ttl.text } : {}),
    ...(load.policy !== undefined ? { policy: load.policy.text as CachePolicy } : {}),
  };
  const page =
    load.page === undefined
      ? undefined
      : { cache: load.page.value.text as 'never' | 'persist', ...(load.page.duration !== undefined ? { ttl: load.page.duration.text } : {}) };
  const strategy: StrategyDecl = {
    ...(load.mode !== undefined ? { mode: load.mode.text as RouteMode } : {}),
    ...(Object.keys(data).length > 0 ? { data } : {}),
    ...(page !== undefined ? { page } : {}),
  };
  // Only a mode is a declared mode: `load ttl 5m` sets how the data is cached, and the route still
  // takes its mode from the plugin's `defaults` (or the inference) without a `FUD0397`.
  return { declared: strategy.mode !== undefined, strategy };
}
