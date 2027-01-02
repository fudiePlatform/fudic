/**
 * `fudic_record`: what a person decides, or what closes a piece, in its history (SDD-77 §4.6).
 * `approved` and `accepted` are the plans of `fudic approve` and `fudic accept`, with their hash
 * and their tag; `reopened` and `done` are written here, `done` only when every phase is.
 */

import { existsSync, statSync } from 'node:fs';
import { userInfo } from 'node:os';
import { basename, relative } from 'node:path';
import { FUD1401, FUD1404, FUD1407, FUD1410, FUD1414, FUD1426, FUD1427 } from '@fudic/diagnostics';
import { git, inputsHash, nodeIo, record, unitState } from '@fudic/history';
import { toPosix } from '@fudic/typecheck';
import { keepApproved } from './approved.js';
import type { Checks } from './checks.js';
import { locate } from './locate.js';
import { looked } from './look.js';
import { lookHashOf } from './look-hash.js';
import { isOpen, phasesOf } from './phases.js';
import { stepOf } from './status.js';
import { runPlan } from './plans.js';
import { isFudicProject, projectOf, type Project } from './project.js';
import type { Answer } from './respond.js';

export const RECORD_EVENTS = ['approved', 'accepted', 'reopened', 'look', 'done', 'locked'] as const;
export type RecordEvent = (typeof RECORD_EVENTS)[number];

export interface RecordInput {
  /** A component's or a route's `.fud`, or its folder. */
  readonly piece: string;
  readonly event: RecordEvent;
  readonly text?: string;
}

function posix(path: string): string {
  return path.replace(/\\/gu, '/');
}

/** The `.fud` of a piece: the file itself, or the one named after its folder. */
function unitOf(path: string): string {
  return existsSync(path) && statSync(path).isDirectory() ? `${path}/${basename(path)}.fud` : path;
}

/**
 * What was recorded, and the piece as it is after it: its phase, approval and look, and its next
 * step. The chat does not have to ask `fudic_status` after every record.
 */
export async function recordEvent(project: Project, checks: Checks, input: RecordInput): Promise<Answer> {
  const { root } = project;
  if (!isFudicProject(root)) return { body: {}, diagnostics: [FUD1404({ folder: root })], failed: true };
  const located = locate(root, input.piece);
  if ('error' in located) return { body: {}, diagnostics: [located.error], failed: true };
  const unit = unitOf(located.path);
  const shown = posix(relative(root, unit));
  if (!existsSync(unit)) return { body: {}, diagnostics: [FUD1401({ file: shown, reason: 'missing' })], failed: true };
  const answer = await recorded(project, checks, input, unit, shown);
  if (answer.failed === true) return answer;
  const after = (await phasesOf(root, checks)).find((u) => u.piece === shown);
  if (after === undefined) return answer;
  const state = { phase: after.phase, approval: after.approval, ...(after.kind === 'component' ? { look: after.look } : {}) };
  return { ...answer, body: { ...answer.body, piece: shown, state }, next: after.phase === 'done' && !after.complete ? null : stepOf(after) };
}

async function recorded(project: Project, checks: Checks, input: RecordInput, unit: string, shown: string): Promise<Answer> {
  const { root } = project;
  const text = input.text?.trim() ?? '';
  if (input.event !== 'reopened' && (await unitState(unit, nodeIo(root))).locked !== 'none') {
    return { body: { piece: shown }, diagnostics: [FUD1414({ file: shown })], failed: true };
  }
  const { cli } = await checks.fudic();

  switch (input.event) {
    case 'approved': {
      const { answer } = await runPlan(cli, project, ['approve', shown], { dryRun: false });
      // As the user saw it: what an expired approval is compared with (finding 47).
      if (answer.failed !== true) keepApproved(root, shown);
      return answer;
    }
    case 'accepted':
      if (text === '') return { body: {}, diagnostics: [FUD1410({ event: 'accepted' })], failed: true };
      return (await runPlan(cli, project, ['accept', shown, text], { dryRun: false })).answer;
    case 'reopened':
      if (text === '') return { body: {}, diagnostics: [FUD1410({ event: 'reopened' })], failed: true };
      await record(unit, { kind: 'reopened', by: 'agent', text }, nodeIo(root));
      return { body: { piece: shown, recorded: ['reopened'] } };
    case 'look':
      return look(project, checks, unit, shown);
    case 'done':
      return done(project, checks, unit, shown);
    case 'locked':
      return lock(project, checks, unit, shown);
  }
}

/** `documented`, `connected` and `done`, once every phase of the piece is finished. */
async function done(project: Project, checks: Checks, unit: string, shown: string): Promise<Answer> {
  const { root } = project;
  await checks.run();
  const units = await phasesOf(root, checks);
  const found = units.find((u) => u.piece === shown);
  if (found === undefined) return { body: {}, diagnostics: [FUD1401({ file: shown, reason: 'missing' })], failed: true };
  // A finished piece is `done` too, but only the history's `done` line closes it.
  if (found.phase === 'done' && !found.complete) return { body: { piece: shown, recorded: [] }, next: null };
  if (!found.complete) return { body: { piece: shown, phase: found.phase }, diagnostics: [FUD1407({ file: shown, phase: found.phase })], failed: true };

  const io = nodeIo(root);
  const before = await unitState(unit, io);
  const named = new Set(before.lines.flatMap((line) => (line.event.kind === 'connected' ? line.event.functions : [])));
  const [documented, props] = found.documented.split('/').map(Number) as [number, number];
  const recorded: string[] = ['documented'];
  await record(unit, { kind: 'documented', documented, props }, io);
  const fresh = found.connectedFunctions.filter((name) => !named.has(name));
  if (fresh.length > 0) {
    await record(unit, { kind: 'connected', functions: fresh }, io);
    recorded.push('connected');
  }
  await record(unit, { kind: 'done' }, io);
  recorded.push('done');
  return { body: { piece: shown, recorded } };
}

/** `locked by <person> hash <inputs>`: the user closed a finished piece. One with a phase left is not. */
async function lock(project: Project, checks: Checks, unit: string, shown: string): Promise<Answer> {
  const { root } = project;
  const found = (await phasesOf(root, checks)).find((u) => u.piece === shown);
  if (found === undefined) return { body: {}, diagnostics: [FUD1401({ file: shown, reason: 'missing' })], failed: true };
  if (isOpen(found)) return { body: { piece: shown, phase: found.phase }, diagnostics: [FUD1407({ file: shown, phase: found.phase })], failed: true };
  const io = nodeIo(root);
  const hash = await inputsHash(unit, io);
  await record(unit, { kind: 'locked', by: await personOf(root), hash }, io);
  return { body: { piece: shown, recorded: ['locked'], hash } };
}

/** Who approves: the name git commits with, or the user of the system. */
async function personOf(root: string): Promise<string> {
  return (await git(root, ['config', 'user.name'])) ?? userInfo().username;
}

/**
 * `look by <person> hash <lookHash>`: the user approved how the component looks, over the shots
 * `fudic_look` took of it as its files are now (SDD-78 §4.5). Without them nothing is written:
 * what nobody saw is not approved.
 */
async function look(project: Project, checks: Checks, unit: string, shown: string): Promise<Answer> {
  const { root } = project;
  const piece = (await checks.service()).pieces().find((p) => toPosix(p.file) === toPosix(unit));
  if (piece?.kind !== 'component') return { body: { piece: shown }, diagnostics: [FUD1426({ file: shown, reason: 'route' })], failed: true };
  const hash = lookHashOf(piece.file, projectOf(await checks.folders(), root, piece.file), root);
  if (!looked(root, piece.name, hash)) return { body: { piece: shown }, diagnostics: [FUD1427({ file: shown })], failed: true };
  await record(unit, { kind: 'look', by: await personOf(root), hash }, nodeIo(root));
  return { body: { piece: shown, recorded: ['look'], hash } };
}
