/**
 * Which group of a component fixture's `export const services` a paint of it provides, when it
 * is painted out of a `.fudspec` — by `fudic_render`, `fudic_look` or the showcase — where no
 * criterion's `services` line names one.
 *
 * The one asked for by name, when there is one. Otherwise the group named after the case, the only
 * group when there is one, and none when there are none. With several and none of those, it is
 * not guessed: the caller says which groups there are.
 */

export type ServicesChoice =
  | { readonly group?: string }
  /** `asked`: the name that is not a group; absent when several groups and none is named. */
  | { readonly asked?: string; readonly groups: readonly string[] };

export function servicesGroup(groups: readonly string[], caseName: string | undefined, asked: string | undefined): ServicesChoice {
  if (asked !== undefined) return groups.includes(asked) ? { group: asked } : { asked, groups };
  if (caseName !== undefined && groups.includes(caseName)) return { group: caseName };
  if (groups.length < 2) return groups.length === 0 ? {} : { group: groups[0]! };
  return { groups };
}
