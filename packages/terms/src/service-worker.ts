/**
 * A page's Service Worker, as `offline` needs to know it. A registration the page asked for a moment
 * ago may not be recorded yet when a term asks for it, and then the term would cut the network
 * without waiting for the worker. So, before any script of the page runs, every `register()` call
 * is kept: a term waits for those first, and only then asks for the registration.
 */

/** The global the page keeps its `register()` calls in, settled either way. */
export const REGISTERING = '__fudicRegistering';

/** Runs before the page's own scripts (`addInitScript`): keeps every `register()` call. */
export const SERVICE_WORKER_PROBE = `(() => {
  const container = navigator.serviceWorker;
  if (container === undefined) return;
  const register = container.register.bind(container);
  const asked = (globalThis.${REGISTERING} = []);
  container.register = (...args) => {
    const registering = register(...args);
    asked.push(registering.then(() => undefined, () => undefined));
    return registering;
  };
})();`;
