// TEMPORARY (Cloudflare measurement): the preview suite against the app running in wrangler dev on 4174.
import base from './playwright.config';

export default {
  ...base,
  projects: [{ name: 'preview', testIgnore: /sesion\.spec\.ts/u, use: { baseURL: 'http://localhost:4174' } }],
  webServer: [],
};
