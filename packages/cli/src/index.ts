/**
 * Entry point of `@fudic/cli` (SDD-22). The public surface is the plan API — every
 * command is `plan* → apply`, and the binary is a shell over it.
 */

export { VERSION } from './version.js';

export type {
  AppOptions,
  BaseOptions,
  CliError,
  ComponentOptions,
  FileChange,
  FmtOptions,
  LayoutOptions,
  NewOptions,
  PackageManager,
  PageOptions,
  Plan,
  PlanCommand,
  PlanDiagnostic,
  ProjectOptions,
  SpecOptions,
  TermOptions,
  TranslateOptions,
  TranslatePlan,
  LocaleSummary,
  WorkspaceOptions,
} from './types.js';

export { planFmt, filesOf } from './plans/fmt.js';
export { planNew } from './plans/new.js';
export { planWorkspace } from './plans/workspace.js';
export { planApp } from './plans/app.js';
export { planLib } from './plans/lib.js';
export {
  findProjects,
  targetProject,
  workspaceRoot,
  WORKSPACE_FILE,
  type Project,
} from './workspace/discover.js';
export { placeProject, APPS_DIR, LIBS_DIR, type Placement } from './workspace/place.js';
export { planComponent } from './plans/component.js';
export { planAdd } from './plans/add.js';
export { planService, planForm } from './plans/piece.js';
export { planStyle } from './plans/style.js';
export { planMiddleware } from './plans/middleware.js';
export { planRule } from './plans/rule.js';
export { planCheck, type CheckKind } from './plans/check.js';
export { planSpec, typeScriptProps, type PropsReader } from './plans/spec.js';
export { planTerm } from './plans/term.js';
export { planTranslate } from './plans/translate.js';
export { planPage } from './plans/page.js';
export { planLayout } from './plans/layout.js';
export { planSnippet } from './plans/snippet.js';
export { apply } from './apply.js';
export { run, defaultDeps, planOf, type PlannedCommand, type RunDeps, type Streams } from './run.js';

export { parseArgs, type ParsedCommand, type GlobalFlags } from './args.js';
export { GENERAL_HELP } from './help/general.js';
export { commandHelp, type Topic } from './help/commands.js';
export { formatUsageError, type UsageError } from './help/usage.js';
export { suggestTag, validateTag } from './tag.js';
export { routeToFile } from './route.js';
// `LAYOUTS_DIR` is no longer re-exported here: the directory convention has an owner of its
// own now (`@fudic/conventions`), and a second way to reach the same name is the shape the
// bug had.
export { resolveLayout, type LayoutResolution } from './layout.js';
export { anchorFor, alreadyLinked, componentLinkTag, wireComponentLink } from './wire.js';
export { parseFud, staticAttr, type ParsedFud } from './parse.js';
export { renderTemplate, templatePath, TEMPLATES, type TemplateSpec, type TemplateRole } from './templates.js';
// The block builders are public because a second consumer materializes the same templates:
// the editor's document skeletons (SDD-28 §3.2), which must come out byte for byte identical
// to what `fudic g` writes.
export {
  renderSectionBlocks,
  sectionBlocks,
  serverLink,
  styleBlock,
} from './templates.js';
export { formatChange, formatDiagnostic, formatDiff, formatError, formatPlan, planToJson } from './report.js';
export {
  nodeReadIo,
  nodeWriteIo,
  nodeCommandRunner,
  needsShell,
  walkFud,
  type ReadIo,
  type WriteIo,
  type CommandRunner,
} from './io.js';
export * from './diagnostics.js';
