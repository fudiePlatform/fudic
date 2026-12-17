/** What `fudic add fudic-connector-folder` writes: nothing but a line of `.gitignore`. */

import type { ScaffoldInput, ScaffoldPlan } from '@fudic/deploy';

export function scaffoldPlan(project: ScaffoldInput): ScaffoldPlan {
  return {
    files: [],
    devDependencies: {},
    types: [],
    allowBuilds: [],
    // What is prepared is rebuilt by every fudic build: git does not keep it.
    ignored: { dir: project.root, entries: ['.fudic/folder/'] },
  };
}
