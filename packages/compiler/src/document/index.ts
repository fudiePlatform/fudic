/**
 * Document structure: validation + classification over the flat HTML tree (SDD-10).
 * Canonical re-export.
 */

export type {
  StructuredDocument,
  ComponentDocument,
  RouteDocument,
  LayoutDocument,
  SnippetDocument,
  SnippetHost,
} from './nodes.js';
export {
  structureDocument,
  isComponentLink,
  isLayoutLink,
  isSnippetLink,
  isServerLink,
  cssMarkerForm,
  cssFormOf,
  CSS_MARKER,
  iconsMarkerForm,
  ICONS_MARKER,
  type IconsForm,
  type CssForm,
} from './structure.js';
export { alreadyLinked, componentLinkAnchor, componentLinkTag, type LinkAnchor } from './anchor.js';
export { fudComments, type FudComment } from './comments.js';
export { parseStructured } from './parsed.js';
