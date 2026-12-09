/**
 * Firefox on Windows and macOS (SDD-90 §4.2): it trusts what the system trusts while
 * `security.enterprise_roots.enabled` is on, which is its default since Firefox 120. Fudic never
 * writes its configuration: `--check` reads each profile and names the preference where a profile
 * turned it off.
 */

import { join } from 'node:path';
import type { TrustContext } from './types.js';

export const ENTERPRISE_ROOTS = 'security.enterprise_roots.enabled';

const PREF = /user_pref\(\s*"security\.enterprise_roots\.enabled"\s*,\s*(true|false)\s*\)/gu;

/** Where the profiles of Firefox are on `platform`. */
export function firefoxProfiles(platform: 'win32' | 'darwin', ctx: TrustContext): string {
  return platform === 'win32'
    ? join(ctx.env['APPDATA'] ?? join(ctx.home, 'AppData', 'Roaming'), 'Mozilla', 'Firefox', 'Profiles')
    : join(ctx.home, 'Library', 'Application Support', 'Firefox', 'Profiles');
}

/** The last value a file gives the preference, or `undefined` when it does not name it. */
function prefIn(ctx: TrustContext, file: string): boolean | undefined {
  if (!ctx.fs.exists(file)) return undefined;
  const values = [...ctx.fs.read(file).matchAll(PREF)].map((match) => match[1] === 'true');
  return values.at(-1);
}

/** A line per profile of Firefox that does not trust the system's store; none without Firefox. */
export function firefoxLines(platform: 'win32' | 'darwin', ctx: TrustContext): readonly string[] {
  const root = firefoxProfiles(platform, ctx);
  const lines: string[] = [];
  for (const profile of ctx.fs.list(root)) {
    const dir = join(root, profile);
    // `user.js` is read after `prefs.js` and wins.
    const value = prefIn(ctx, join(dir, 'user.js')) ?? prefIn(ctx, join(dir, 'prefs.js'));
    if (value === false) {
      lines.push(`Firefox (${profile}): not trusted, it ignores the system's store: set ${ENTERPRISE_ROOTS} to true in about:config`);
    }
  }
  return lines;
}
