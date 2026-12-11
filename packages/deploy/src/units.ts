/**
 * The deploy groups of a project (SDD-92 §3.5): the apps with `deploy`, joined by `group`. A group
 * is what goes out together — one Worker, on Cloudflare — and each one carries the runtime of every
 * app, so two groups on one domain need not know of each other (§4.2).
 */

import { CONFIG_FILE } from '@fudic/config';
import { FUD0725, FUD1614, type FudDiagnostic } from '@fudic/diagnostics';
import type { BuiltApp, DeployUnit } from './types.js';

/** How an app is named to a person: its `id`, or its folder when it has none. */
export const appName = (app: BuiltApp): string => (app.id === '' ? app.root : app.id);

export interface DeployUnits {
  readonly units: readonly DeployUnit[];
  readonly diagnostics: readonly FudDiagnostic[];
}

/** The groups of `apps`, in the order their first app comes; apps without `deploy` stay out. */
export function deployUnits(apps: readonly BuiltApp[]): DeployUnits {
  const deployed = apps.filter((app) => app.deploy !== undefined);
  const groups = new Map<string, BuiltApp[]>();
  for (const app of deployed) {
    const group = app.deploy!.group;
    groups.set(group, [...(groups.get(group) ?? []), app]);
  }
  const diagnostics: FudDiagnostic[] = [];
  for (const [group, members] of groups) {
    const bases = new Map<string, BuiltApp>();
    const first = members[0]!;
    for (const app of members) {
      // One group goes out one way: what it is published with is its first app's target.
      if (app.deploy!.target !== first.deploy!.target) {
        const reason = `group "${group}" goes to "${first.deploy!.target}" with ${appName(first)}, and ${appName(app)} says "${app.deploy!.target}": one group, one target`;
        diagnostics.push(FUD0725({ file: `${app.root}/${CONFIG_FILE}`, problem: 'deploy', reason }));
      }
      const other = bases.get(app.base);
      if (other !== undefined) diagnostics.push(FUD1614({ group, base: app.base, apps: [appName(other), appName(app)] }));
      else bases.set(app.base, app);
    }
  }
  return { units: [...groups].map(([name, members]) => ({ name, apps: members, runtime: deployed })), diagnostics };
}
