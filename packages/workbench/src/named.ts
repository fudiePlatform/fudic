/**
 * A script for every page, before its own. A field in a shadow root takes the name of a `<label>` of
 * the page by reference, with `ariaLabelledByElements`, where the browser has no Reference Target. The
 * browser reads it and Playwright does not: the text is left in an attribute, that `@fudic/terms` looks at too.
 */
export const NAMED = `(() => {
  if ('referenceTarget' in ShadowRoot.prototype) return;
  const own = Object.getOwnPropertyDescriptor(Element.prototype, 'ariaLabelledByElements');
  if (own === undefined) return;
  Object.defineProperty(Element.prototype, 'ariaLabelledByElements', {
    ...own,
    set(elements) {
      own.set.call(this, elements);
      const text = (elements ?? []).map((one) => one.textContent).join(' ').replace(/\\s+/gu, ' ').trim();
      if (text === '') this.removeAttribute('data-fudic-named');
      else this.setAttribute('data-fudic-named', text);
    },
  });
})()`;
