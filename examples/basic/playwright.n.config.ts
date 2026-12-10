import base from './playwright.config';
export default { ...base, projects: [{ name: 'preview', use: { baseURL: 'http://localhost:4999' } }], webServer: [] };
