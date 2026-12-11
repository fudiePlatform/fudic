import { resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { componentFiles } from '../src/links.js';

/** An absolute root on the system the suite runs on: `C:/p` on Windows, `/p` elsewhere. */
const P = resolve('/p').replaceAll('\\', '/');

/** A disk of `.fud` sources by absolute path. */
function disk(files: Record<string, string>): (path: string) => string | undefined {
  return (path) => files[path];
}

describe('componentFiles — criterion 5, what a component reads', () => {
  it('is the component and, transitively, every component it links relatively, each once', () => {
    const read = disk({
      [`${P}/src/app-card.fud`]:
        '<link rel="component" href="./app-badge.fud">\n<link href="../ui/app-icon.fud" rel=\'component\'>\n<app-card></app-card>',
      [`${P}/src/app-badge.fud`]: '<link rel="component" href="../ui/app-icon.fud">\n<link rel="component" href="./app-card.fud">',
      [`${P}/ui/app-icon.fud`]: '<app-icon></app-icon>',
    });
    // The component as the system writes it: with backslashes on Windows.
    expect([...componentFiles(`${P}/src/app-card.fud`.replaceAll('/', sep), read)].sort()).toEqual([
      `${P}/src/app-badge.fud`,
      `${P}/src/app-card.fud`,
      `${P}/ui/app-icon.fud`,
    ]);
  });

  it('does not follow a library, a stylesheet, a link without href, or a file it cannot read', () => {
    const read = disk({
      [`${P}/src/app-card.fud`]:
        '<link rel="component" href="@acme/ui/button.fud">\n' +
        '<link rel="stylesheet" href="./theme.css">\n' +
        '<link rel="component">\n' +
        '<link rel="component" href="./gone.fud">',
    });
    expect([...componentFiles(`${P}/src/app-card.fud`, read)]).toEqual([`${P}/src/app-card.fud`, `${P}/src/gone.fud`]);
  });

  it('is the component alone when it cannot be read', () => {
    expect([...componentFiles(`${P}/src/app-card.fud`, () => undefined)]).toEqual([`${P}/src/app-card.fud`]);
  });
});
