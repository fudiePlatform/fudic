/**
 * `fudic_status`: where the project is and the one next step (SDD-77 §4.4). It keeps nothing:
 * everything is read off the files, the history and the check. Nothing is run — a test or a
 * criterion counts as its last run in the history.
 */

import { readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { ROUTES_DIR } from '@fudic/conventions';
import { errorPageOf, nodePackageFs } from '@fudic/resolve';
import { FUD1401 } from '@fudic/diagnostics';
import { diffApproved, signedFiles } from './approved.js';
import type { Checks } from './checks.js';
import { nextOf, problemsOf, summaryOf } from './check.js';
import { isLibrary, isOpen, phasesOf, type Phase, type Unit } from './phases.js';
import { isFudicProject, isWorkspace, NO_COMMIT, type Project } from './project.js';
import type { Answer } from './respond.js';
import type { Session } from './session.js';

function posix(path: string): string {
  return path.replace(/\\/gu, '/');
}

/** The prefix of a project's tags, from its `fudic.json`; undefined without one. */
function prefixOf(root: string): string | undefined {
  try {
    const { prefix } = JSON.parse(readFileSync(`${root}/fudic.json`, 'utf8')) as { prefix?: unknown };
    return typeof prefix === 'string' ? prefix : undefined;
  } catch {
    return undefined; // a workspace's root has no fudic.json, and its projects each their own prefix
  }
}

/**
 * Which error page the project paints with, and where it comes from (SDD-87 §3.7): its own, a
 * library's of its chain, two libraries' (FUD1570 in the build) or none. A page that arrives
 * without anybody naming it has to be said where the agent looks. Files relative to the project.
 */
function errorPageField(root: string): Readonly<Record<string, unknown>> {
  const io = nodePackageFs();
  const real = posix(io.realPath(root));
  const source = errorPageOf(root, ROUTES_DIR, io);
  const rel = (file: string): string => posix(relative(real, file));
  switch (source.kind) {
    case 'own':
      return { from: 'own', file: rel(source.file) };
    case 'library':
      return { from: source.package, file: rel(source.file) };
    case 'ambiguous':
      return { from: 'ambiguous', libraries: source.libraries.map((l) => l.package) };
    case 'none':
      return { from: 'none' };
  }
}

/** What the project is: an app, a library or a workspace, the prefix of its tags and its error page. */
function projectOf(project: Project, folders: readonly string[]): Readonly<Record<string, unknown>> {
  const { root } = project;
  if (isWorkspace(root)) {
    const deploys = folders.flatMap((f) => {
      const deploy = deployOf(f);
      return deploy === undefined ? [] : [{ project: posix(relative(root, f)), ...deploy }];
    });
    return { name: project.name, kind: 'workspace', projects: folders.map((f) => posix(relative(root, f))), ...(deploys.length > 0 ? { deploy: deploys } : {}) };
  }
  const prefix = prefixOf(root);
  const deploy = deployOf(root);
  return {
    name: project.name,
    kind: isLibrary(root) ? 'lib' : 'app',
    ...(prefix !== undefined ? { prefix } : {}),
    errorPage: errorPageField(root),
    ...(deploy !== undefined ? { deploy } : {}),
  };
}

/** Where the app at `dir` is deployed (SDD-92 §3.5): its target and its group, the `id` when it names none. */
function deployOf(dir: string): { readonly target: string; readonly group: string } | undefined {
  try {
    const config = JSON.parse(readFileSync(join(dir, 'fudic.json'), 'utf8')) as { readonly id?: unknown; readonly deploy?: { readonly target?: unknown; readonly group?: unknown } };
    const { deploy } = config;
    if (typeof deploy?.target !== 'string') return undefined;
    return { target: deploy.target, group: typeof deploy.group === 'string' ? deploy.group : String(config.id ?? '') };
  } catch {
    return undefined;
  }
}

/** A piece as the answer lists it. */
function shown(unit: Unit): Readonly<Record<string, unknown>> {
  return {
    piece: unit.piece,
    kind: unit.kind,
    name: unit.name,
    phase: unit.phase,
    approval: unit.approval,
    ...(unit.kind === 'component' ? { look: unit.look } : {}),
    server: unit.server,
    tests: unit.tests,
    spec: unit.spec,
    documented: unit.documented,
    functions: unit.functions,
  };
}

/**
 * What changed in what the user approved since they approved it: against the copy kept when it
 * was approved, or else against the commit of the approval. `null` when neither can say — no
 * copy, and files git never had (finding 47) or no git at all.
 */
function diffSince(project: Project, unit: Unit): string | null {
  const kept = diffApproved(project.root, unit.piece);
  if (kept !== null) return kept;
  if (unit.approvedAt === undefined || unit.approvedAt === NO_COMMIT) return null;
  try {
    const diff = project.git(project.root, ['diff', unit.approvedAt, '--', ...signedFiles(unit.piece)]);
    return diff === '' ? null : diff;
  } catch {
    return null; // a commit the repository no longer has, or no git at all
  }
}

/** The topic of the guide a phase sends the model to write, if it writes a kind of file. */
function topicOf(unit: Unit): string | undefined {
  const topics: Partial<Record<Phase, string>> = {
    criteria: 'fudspec',
    api: 'fudapi',
    red: 'testing',
    view: unit.kind === 'route' ? 'pages' : 'components',
    connect: 'fudapi',
    document: 'components',
  };
  return topics[unit.phase];
}

/** A run that passed: now, or before the files changed. */
const green = (run: string): boolean => run.startsWith('pass ') || run === 'stale (was pass)';

/** What is left of a run that does not pass, as a step says it. */
function left(what: string, run: string): string {
  return run.startsWith('stale') ? `${what} (not run since the files changed)` : `${what} (${run})`;
}

/** The step of a piece in `view`: what does not pass yet, or what to run again. */
function viewStep(unit: Unit): string {
  const { piece } = unit;
  if (green(unit.tests) && green(unit.spec)) {
    const again = [unit.tests.startsWith('stale') ? 'fudic_test' : null, unit.spec.startsWith('stale') ? 'fudic_spec_run' : null].filter((t) => t !== null);
    return `The files of ${piece} changed since its last green run: run ${again.join(' and ')} again.`;
  }
  const failing = [green(unit.tests) ? null : left('its unit tests', unit.tests), green(unit.spec) ? null : left('its criteria', unit.spec)].filter((t) => t !== null);
  return (
    `Write the view of ${piece} until ${failing.join(' and ')} pass. Do not change the tests or the .fudspec: ` +
    'if one of them is wrong, show the user why and change it only with their yes.'
  );
}

/** The one step a piece is waiting for, by its phase. */
export function stepOf(unit: Unit): string {
  const { piece, name } = unit;
  const stem = piece.slice(0, -'.fud'.length);
  switch (unit.phase) {
    case 'criteria':
      return (
        `Ask the user for ${unit.kind === 'route' ? 'what the page shows and does' : 'the props and the behaviour'} of ${name}. ` +
        `Write what they say — or your proposal, when they are vague — in ${stem}.fudspec and its fixture, show it to them ` +
        `and wait for their approval. Only then call fudic_record { piece: "${piece}", event: "approved" }.`
      );
    case 'api':
      return `Link the .fudapi of ${piece} from it with <link rel="server" href="…">, and declare in it what ${name} needs from the server.`;
    case 'red':
      return (
        `Write the unit tests of ${piece} in ${stem}.test.ts, then run fudic_test and fudic_spec_run: every test and every ` +
        'criterion must fail for the right reason (fail, not broken). Do not write the view yet.'
      );
    case 'view':
      return viewStep(unit);
    case 'connect':
      return `Write the handlers of ${piece}'s functions: fudic_contract { id: "${unit.api!}" } says what is missing and where.`;
    case 'document':
      return `Document ${piece}: a JSDoc on the component and one on each prop (${unit.documented} props have one).`;
    case 'showcase':
      return `The showcase of the library is out of date: call fudic_generate { kind: "showcase", name: "${basename(unit.project)}" }.`;
    case 'look': {
      const step = `Run fudic_look { piece: "${piece}" } and show the user how ${name} looks in each case. fudic_record look only after they approve it.`;
      return unit.look === 'expired' ? `The look of ${name} changed since it was approved. ${step}` : step;
    }
    default:
      // `done`: a piece left to close; its every phase is finished.
      return `${piece} is finished: call fudic_record { piece: "${piece}", event: "done" }.`;
  }
}

/** The step, with the guide first when its topic was not read in this session. */
export function withGuide(step: string, unit: Unit, session: Session): string {
  const topic = topicOf(unit);
  return topic === undefined || session.has(topic) ? step : `${step} Call fudic_guide { topic: "${topic}" } first.`;
}

/** What to do in a folder with no project: the folder named, for a server started in the wrong one. */
function ask(root: string): string {
  return (
    `There is no fudic project in ${posix(root)}. If the user's project is in another folder, the server was ` +
    'started in the wrong one: tell them to start fudic-mcp with --cwd <folder>. Otherwise ask the user only what is ' +
    'missing to create it — what it is for, its pages or components, its name and the prefix of its tags —, then call fudic_new.'
  );
}

/** The piece a `fudic_status { piece }` names: its `.fud`, its folder, its tag or its route. */
function focused(units: readonly Unit[], asked: string): Unit | undefined {
  const path = posix(asked).replace(/^\.\//u, '').replace(/\/$/u, '');
  return units.find((u) => u.piece === path || u.piece.startsWith(`${path}/`) || u.name === asked);
}

/** Before the first component is approved: the tokens it will be built with, agreed with the user. */
const TOKENS =
  'Before the first component, agree the design tokens with the user: show them what fudic_symbols { kind: "tokens" } ' +
  'lists (colours, spacing, type) and ask whether they fit, or what to change.';

/** The most errors a status lists; its summary counts them all, and `fudic_check` lists the rest. */
const STATUS_ERRORS = 5;

/** The other pieces still open, for a model that is working on one of them and not on the first. */
export function alsoOpen(units: readonly Unit[], step: Unit): string {
  const others = units.filter((u) => u !== step && isOpen(u));
  if (others.length === 0) return '';
  const listed = others.slice(0, 5).map((u) => `${u.piece} (${u.phase})`).join(', ');
  return ` Also open: ${listed}${others.length > 5 ? ', …' : ''}. To work on another, call fudic_status { piece }.`;
}

export async function statusOf(project: Project, checks: Checks, session: Session, piece?: string): Promise<Answer> {
  const { root } = project;
  if (!isFudicProject(root)) return { body: { phase: 'none', folder: posix(root) }, next: ask(root) };

  const problems = await problemsOf(await checks.run(), checks);
  const summary = summaryOf(problems);
  const units = await phasesOf(root, checks);
  const focus = piece === undefined ? undefined : focused(units, piece);
  if (piece !== undefined && focus === undefined) return { body: { piece }, diagnostics: [FUD1401({ file: piece, reason: 'missing' })], failed: true };
  const open = focus ?? units.find(isOpen);
  const expired = (focus === undefined ? units : [focus]).filter((u) => u.approval === 'expired');
  const diffs = new Map(expired.map((u) => [u, diffSince(project, u)]));
  const body = {
    phase: open?.phase ?? 'done',
    project: projectOf(project, await checks.folders()),
    summary: { errors: summary['errors'], warnings: summary['warnings'] },
    units: units.map(shown),
    ...(expired.length > 0 ? { expired: expired.map((u) => ({ piece: u.piece, since: u.approvedAt ?? NO_COMMIT, diff: diffs.get(u) ?? null })) } : {}),
  };

  // 2. Never a step forward with errors.
  const fix = nextOf(problems, root);
  // The errors it counts are listed too, wherever they are: a count with no list sends the model
  // looking in the file it was working on (finding 121).
  if (fix !== null) return { body, diagnostics: problems.filter((p) => p.severity === 'error').slice(0, STATUS_ERRORS), next: fix };
  // 3. What the user approved changed: they approve it again before anything is built on it.
  const first = expired[0];
  if (first !== undefined) {
    const shown = diffs.get(first) === null ? `${signedFiles(first.piece).join(' and ')} as they are now (there is no copy of what they approved to compare with)` : 'the diff in "expired"';
    return {
      body,
      next:
        `The approval of ${first.piece} expired: what the user approved changed since. Show the user ${shown}, ` +
        `ask them to approve it again, and only then call fudic_record { piece: "${first.piece}", event: "approved" }.`,
    };
  }
  // 4 and 5. The first piece not finished, in the order of the files; or the first left to close.
  if (open !== undefined && isOpen(open)) {
    const first = open.kind === 'component' && open.phase === 'criteria' && units.every((u) => u.kind !== 'component' || u.approval === 'none');
    const step = withGuide(stepOf(open), open, session);
    return { body, next: `${first ? `${TOKENS} ` : ''}${step}${alsoOpen(units, open)}` };
  }
  if (focus !== undefined) return { body, next: `${focus.piece} is done.${alsoOpen(units, focus)}` };
  // 6. Everything is done.
  return { body, next: null };
}
