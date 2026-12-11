/**
 * `@fudic/cloudflare` (SDD-92 §3.8): the Cloudflare adapter of `fudic deploy`, in Node. What runs
 * in the Worker is `@fudic/cloudflare/worker`; `cloudflare:workers` in Node, `@fudic/cloudflare/dev`.
 */

export { groupWranglerFile, wranglerFileOf } from './wrangler-file.js';
