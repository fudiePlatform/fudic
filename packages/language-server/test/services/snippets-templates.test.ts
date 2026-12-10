/**
 * SDD-28 §3.2 / criterion 2 — the skeletons and the CLI templates are the same text.
 *
 * `fudic g component` and the `component` snippet have to hand over the same file. They are
 * not the same call: the server ships as a single bundle, so its bodies are constants, while
 * the CLI reads real files from `templates/`. What keeps them from drifting is this test —
 * the same arrangement that already keeps the editor's formatter and `fudic fmt` honest.
 *
 * The templates are materialized with the TABSTOPS as their placeholder values, because that
 * is what a snippet body is: the template with its holes named for the editor instead of
 * filled in.
 */

import { describe, expect, it } from 'vitest';
import {
  renderTemplate,
  renderSectionBlocks,
  sectionBlocks,
  styleBlock,
} from '@fudic/cli';
import { componentSkeleton, SNIPPETS } from '../../src/services/snippets.js';

/** The body the catalogue offers for a label, in the `empty-document` scope. */
function bodyOf(label: string): string {
  const found = SNIPPETS.find(
    (snippet) => snippet.label === label && snippet.scope === 'empty-document',
  );
  expect(found, `no skeleton labelled ${label}`).toBeDefined();
  return found!.body;
}

describe('the skeletons are the CLI templates', () => {
  it('component', () => {
    expect(bodyOf('component')).toBe(
      renderTemplate('component.fud', {
        head: styleBlock(),
        tag: '${1:app-button}',
        body: '    $0\n',
      }),
    );
  });

  it('route', () => {
    expect(bodyOf('route')).toBe(
      renderTemplate('route.fud', {
        layoutHref: '${1:../layouts/_layout.fud}',
        code: '',
        title: '${2:Untitled}',
        sections: sectionBlocks([]),
      }),
    );
  });

  it('layout', () => {
    expect(bodyOf('layout')).toBe(
      renderTemplate('layout.fud', {
        lang: '${1:en}',
        // A snippet knows no brand (SDD-89 §3.2): the head carries the marker of the page's sheet
        // alone, as `fudic g layout` writes it in a project with no brand.
        brand:
          "    @* The page's one stylesheet, in the page: the style guide and every sheet above, pruned. *@\n" +
          '    <link rel="stylesheet" href="fudic:css?inline">\n',
        renderHead: '    @RenderHead()\n',
        sections: renderSectionBlocks(['${2:nav}']),
      }),
    );
  });

  /**
   * SDD-41 criterion 14: with a prefix, the two still hand over the same file.
   *
   * The snippet proposes `shop-button` where `fudic g component button` in that same
   * project writes `shop-button`. Byte for byte, with the tabstop where the CLI has the
   * finished tag — which is all a snippet body is.
   */
  it('component, under a project that declares a prefix', () => {
    expect(componentSkeleton('shop-button')).toBe(
      renderTemplate('component.fud', {
        head: styleBlock(),
        tag: '${1:shop-button}',
        body: '    $0\n',
      }),
    );
  });

  it('bites: a body that drifts by one space is caught', () => {
    const drifted = bodyOf('component').replace('<style></style>', '<style> </style>');

    expect(drifted).not.toBe(
      renderTemplate('component.fud', {
        head: styleBlock(),
        tag: '${1:app-button}',
        body: '    $0\n',
      }),
    );
  });
});
