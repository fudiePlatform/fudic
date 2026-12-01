/**
 * Leave the page for `url`, and never settle: the page is going away, and the code after the
 * `await` of the call would run on a value that never came.
 */
export function navigate(url: string): Promise<never> {
  globalThis.location.assign(url);
  return new Promise<never>(() => {});
}
