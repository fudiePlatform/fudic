import { source } from '../make.js';
import type { SourceDiagnostic, SourceInput } from '../types.js';

/** A `class:` or a `style:` binding on the component's own host tag (BUG-32). */
export const FUD0720 = (p: SourceInput & { readonly binding: 'class' | 'style' }): SourceDiagnostic =>
  source(
    'FUD0720',
    'error',
    p.binding === 'class'
      ? '`class:` on the component\'s own tag styles nothing: the classes of this file live inside its shadow, and a class on the host is resolved against the page — write the class where it applies, or expose the state as an attribute'
      : '`style:` on the component\'s own tag is not written: how the host looks is for the page to change — expose the state as an attribute, and style it with `:host([…])`',
    p,
  );
