/**
 * Emit (SDD-15). Canonical re-export: the component dependency graph and the module
 * emitters that turn it into one `.mjs` per component plus one for the page.
 */

export { CodeWriter } from './writer.js';
export type { Anchor, EmitMapping, MappedPart, LinePart } from './writer.js';
export {
  AssetLinker,
  type AssetExists,
  type AssetText,
  type AssetUrl,
  type AssetOrigin,
  type AssetSheet,
} from './assets.js';
export { sheetKey } from './parts.js';
export type { EarlyHint, SheetSite, SheetUse } from './page-sheets.js';
export { inlineRuntimeMarker, RUNTIME_MARKER, INLINE_QUERY, asksInline, HEAD_NEEDS } from './parts.js';
export {
  resolveComponents,
  resolveDocument,
  linkHref,
  entryComponent,
  allComponents,
  componentOf,
} from './resolve.js';
export type {
  ResolveIo,
  ResolvedComponent,
  ComponentGraph,
  ResolvedLayout,
  ResolvedApi,
  DocumentGraph,
} from './resolve.js';
export { apiDiagnostics, fileInputDiagnostics } from './api-links.js';
export {
  emitComponentModule,
  emitComponentModuleMapped,
  type ComponentSpecifier,
  type LayoutSpecifier,
  type EmitOptions,
  type EmitOutput,
  type GuideSheet,
  type ProjectStyle,
} from './module.js';
export { lintProjectStyle } from './styles-lint.js';
export { declaredIconProps, graphIconProps, iconDiagnostics, iconsReadBy, sheetIconDiagnostics, type IconPropsOf } from './icons.js';
export { ICON_TYPE } from './icon-facts.js';
export { compactProjectCss } from './project-styles.js';
export {
  emitComponentClientModule,
  emitComponentClientModuleMapped,
} from './client.js';
export {
  emitLayoutModule,
  emitLayoutModuleMapped,
  emitRouteModule,
  emitRouteModuleMapped,
} from './layout.js';

export {
  emitRouteClientModule,
  emitRouteClientModuleMapped,
} from './route-client.js';

export {
  hydratableTags,
  isIntrinsicallyHydratable,
  formAssociatedTags,
  bridgeIds,
  shadowOptions,
  isReactiveRoute,
  routeHydration,
} from './level.js';
export { pageHydratableTags, stillTags } from './page-level.js';
// Whether a page has anything to hydrate, and therefore whether it gets a runtime tag at all.
// Exported because SDD-45 §4.4 makes the BUILD ask it too — a page that does not hydrate has
// no coordinator, so the file has to not be emitted as well as not be linked. Two predicates
// that agree today is a page whose head and whose output stop agreeing the day one of them
// learns something.
export { needsRuntime } from './maps.js';
// And what a page hydrates at load, for the same reason: its head preloads it (BUG-53 §4.3).
export { controlTags, eagerTags } from './maps.js';
// And the two maps the runtime walks from them, so the build raises the same set it does.
export { fudTree, fudBus, type TagMap } from './maps.js';
// And whether it goes out in parts: its coordinator then names the reader of parts (SDD-70 §4.5).
export { inParts } from './markup.js';
export {
  emitComponentIocModule,
  hasDependencyInjection,
  iocName,
  ownsContainer,
  usesDependencyInjection,
  IOC_SUFFIX,
} from './di.js';

// The `control` bindings of a template and their `error` markers, resolved once for both
// branches (SDD-34 §4.3, BUG-41 §4.3).
export { planControls, slotIdOf, issueIdOf, EMPTY_CONTROLS } from './controls.js';
export type { ControlPlan, ControlSite, MarkerSite } from './controls.js';

// The contract questions only a resolved graph can answer, and the three diagnostics that
// need them (BUG-23 §4.4).
export { componentValue } from './component-value.js';
export { graphRegistry, contractDiagnostics, propChannelDiagnostics, declaredPropsOf } from './registry.js';
export { duplicateProviders, injectionDiagnostics, unregisteredInjections } from './di-diagnostics.js';

// The `@code` reading itself, for a caller that holds ONE document and no graph — the
// workspace index, which needs a child's props to expand its tag (BUG-23 task 25).
export { extractCode, codeOfDocument, emittedNamesIn, type Prop, type EmitCall } from './oxc-code.js';
/**
 * The scope analysis of SDD-30 §3.3, public since SDD-29 §4.11: the projection needs the same
 * reading of "a name this markup consumes and does not declare" the emit uses, and a second
 * one would drift from it in exactly the cases that are hard to see.
 */
export { freeReferences, freeReferenceNodes, topLevelBindings, type FragmentAst } from './scope.js';
/**
 * The walk that says which JS a run of markup holds (SDD-30 §3.3), public for the same
 * reason: the projection asks the batch for the AST of a span, and only this walk knows
 * which spans were registered. A second enumeration would ask for a fragment nobody parsed.
 */
export { collectTemplateJs, type JsFragmentVisitor } from './constructs.js';
/**
 * Which attributes are URLs (SDD-51 §3.7), public because the projection types them apart: a
 * URL attribute also takes a `trustedUrl(…)`, and the one list both read cannot drift.
 */
export { isUrlAttr } from './attrs.js';

export { spaceModeOf, collapseSpace, nestedSpaceMode, SPACE_ATTR, type SpaceMode } from './space.js';

// What each style scope of a page can match (SDD-49 §3.3).
export {
  documentSurface,
  shadowSurface,
  templateSurface,
  unionSurfaces,
  exportedParts,
  frameworkAttributesOf,
  pageTokenConsumers,
  type ScopeSurface,
  type StyleScope,
} from './surface.js';
export {
  prunePage,
  sheetDiagnostics,
  projectSheetDiagnostics,
  type PageSheet,
  type PrunedSheet,
} from './prune.js';
// Whether a component adopts the pieces of the style guide it needs (SDD-79).
export { ancestorTagsAt, guideAdoptionDiagnostics, ownStyleCss } from './guide-adoption.js';
export { headingDiagnostics, isHeading, type Expansion as HeadingExpansion } from './headings.js';
export { closestName, emittedBusNames, unheardBusDiagnostics } from './bus-names.js';
export { formFieldsOf, type FieldOf } from './file-fields.js';
