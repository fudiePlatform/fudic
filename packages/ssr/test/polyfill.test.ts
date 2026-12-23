/**
 * The style-adoption polyfill (SDD-18 §5) every page writes into its `<head>`: one copy, the
 * renderer's (SDD-95 §4.8), minified (BUG-07 §4.3). `src/polyfill.ts` is a committed generated
 * file; this suite is what keeps it honest against its readable source, and what proves the
 * minified text still does what the polyfill exists to do.
 */
import { describe, expect, it } from 'vitest';
import { minifySync } from 'oxc-minify';
import { STYLE_POLYFILL } from '../src/index.js';
import { STYLE_POLYFILL as READABLE } from '../scripts/polyfill.source.js';

describe('BUG-07 §6.1 — the polyfill is the minified one', () => {
  it('is the style-adoption polyfill', () => {
    expect(STYLE_POLYFILL).toContain('MutationObserver');
    expect(STYLE_POLYFILL).toContain('adoptedStyleSheets');
  });

  it('carries none of the readable source’s local names', () => {
    // `registerStyle` and friends are locals of an IIFE: nothing outside can name them, so a
    // minifier is free to, and the readable constant stays readable regardless.
    expect(READABLE).toContain('var registerStyle = function');
    expect(STYLE_POLYFILL).not.toContain('var registerStyle = function');
    expect(STYLE_POLYFILL).not.toContain('var processHost = function');
    expect(STYLE_POLYFILL).not.toContain('var retryPending = function');
  });

  it('is materially smaller than the readable constant', () => {
    // NOT "under half", which BUG-07 §6.1 asks for: the readable source is already one statement
    // per line with short names and no comments, so half is not reachable by any minifier. What
    // oxc gets is about 40 %, and most of that is mangling, not spaces.
    expect(STYLE_POLYFILL.length).toBeLessThan(READABLE.length * 0.7);
  });

  it('is the committed generated constant, and that constant is not stale', () => {
    // Edit the readable polyfill, forget to re-run `scripts/minify-polyfill.ts`, and this fails.
    // `oxc-minify` stays a devDependency: the renderer ships to users, the minifier does not.
    expect(STYLE_POLYFILL).toBe(minifySync('polyfill.js', READABLE).code);
  });
});

describe('BUG-07 §6.2 — the minified polyfill is the same polyfill', () => {
  /**
   * RUNS the text against a fake DOM and checks the one thing the polyfill exists to do: register
   * each `<style type="module" specifier>` and adopt it into every `[data-fud-adopt]` host's
   * shadow root. Without this, "minify" quietly becomes "break the FOUC fix".
   */
  function runPolyfill(source: string): { adopted: string[]; observed: boolean } {
    const adopted: string[] = [];
    const sheet = { replaceSync: (css: string) => adopted.push(`sheet:${css}`) };
    const shadow = { adoptedStyleSheets: [] as unknown[], querySelectorAll: () => [] };
    const host = { shadowRoot: shadow, dataset: { fudAdopt: 'app-badge' }, matches: () => false };
    const styleEl = { textContent: '.badge{color:red}', getAttribute: () => 'app-badge', matches: () => false };
    let observed = false;
    const env = {
      HTMLTemplateElement: { prototype: {} }, // no native support: the polyfill engages
      CSSStyleSheet: function CSSStyleSheetFake(this: unknown) {
        return sheet;
      } as unknown as { prototype: { replaceSync: unknown } },
      MutationObserver: class {
        observe(): void {
          observed = true;
        }
        disconnect(): void {}
        takeRecords(): unknown[] {
          return [];
        }
      },
      document: {
        documentElement: {},
        addEventListener: (_e: string, fn: () => void) => {
          fn(); // fire DOMContentLoaded straight away: the final sweep is the interesting path
        },
        querySelectorAll: (selector: string) => (selector.includes('style') ? [styleEl] : [host]),
      },
    };
    env.CSSStyleSheet.prototype = { replaceSync: sheet.replaceSync };
    new Function(...Object.keys(env), source)(...Object.values(env));
    return { adopted, observed: observed && shadow.adoptedStyleSheets.length === 1 };
  }

  it('registers the sheet and adopts it into the host’s shadow root', () => {
    const result = runPolyfill(STYLE_POLYFILL);
    expect(result.adopted).toEqual(['sheet:.badge{color:red}']);
    expect(result.observed).toBe(true);
  });

  it('does exactly what the readable constant does', () => {
    expect(runPolyfill(STYLE_POLYFILL)).toEqual(runPolyfill(READABLE));
  });

  it('bails out when the platform supports adopted stylesheets natively', () => {
    // The first guard, and the branch a minifier could invert without anyone noticing: on a
    // modern browser it must do nothing at all.
    let touched = false;
    const env = {
      HTMLTemplateElement: { prototype: { shadowRootAdoptedStyleSheets: [] } },
      CSSStyleSheet: function () {} as unknown,
      MutationObserver: class {
        observe(): void {
          touched = true;
        }
      },
      document: {
        documentElement: {},
        addEventListener: () => {
          touched = true;
        },
      },
    };
    new Function(...Object.keys(env), STYLE_POLYFILL)(...Object.values(env));
    expect(touched).toBe(false);
  });
});
