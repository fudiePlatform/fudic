/**
 * The `@code` block parser (SDD-08). Canonical re-export.
 */

export type { CodeBlockNode, CodePart, NeutralJs } from './nodes.js';
export { parseCodeBlock } from './code.js';
export { codeNames, visibleNames } from './names.js';
