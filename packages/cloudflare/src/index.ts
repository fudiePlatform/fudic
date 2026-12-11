/**
 * `@fudic/cloudflare` (SDD-92 §3.8): the Cloudflare adapter of `fudic deploy`, in Node. What runs
 * in the Worker is `@fudic/cloudflare/worker`; `cloudflare:workers` in Node, `@fudic/cloudflare/dev`.
 */

export { adapter } from './adapter/index.js';
export { FREE_LIMITS, limitsOf, type CloudflareLimits } from './adapter/limits.js';
export { headersFile } from './adapter/headers-file.js';
export { groupWranglerFile, wranglerFileOf } from './wrangler-file.js';
