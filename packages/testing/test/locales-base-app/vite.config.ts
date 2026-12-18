// Read, not run: the base the app is served at, as `fudic dev` and `fudic build` take it. Vitest
// serves every project at `/`, so a test learns it from here.
export default { base: '/sub/' };
