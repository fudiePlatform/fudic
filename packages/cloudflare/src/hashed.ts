/**
 * The files whose name changes with what they hold, on both sides of a deploy: `fudic deploy` keeps
 * them, and the Worker answers with one its version does not have.
 */

/** The binding of the namespace they are kept in. */
export const FILES_BINDING = 'FUDIC_FILES';

/** The runtime, Vite's `assets/` and the coordinator of each page, at the root or under a `base`. */
export const isHashed = (path: string): boolean =>
  /(?:^\/_fudic\/[^/]+\/.+|\/assets\/.+|\/fudic-main-[\w-]+)\.(?!map$)\w+$/u.test(path);
