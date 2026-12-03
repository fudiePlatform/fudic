/**
 * `fudic add agent <agent>` (finding CLI-20): the file where a coding agent looks for the fudic
 * MCP server. `fudic new` writes Claude Code's, `.mcp.json`; every other agent reads a file of
 * its own, and without it the agent never finds the server.
 *
 * Written where `AGENTS.md` is — the root of the repository `fudic new` created, the app's or the
 * workspace's — so every agent starts the server where the project's agents file says it is.
 * A file that is already there keeps everything else in it: only the `fudic` server is added.
 *
 * The agents configured before are said, because `fudic new` configures one nobody chose:
 * `--only` takes the server out of their files, and leaves the one named the only one.
 */

import { FUD0790 } from '@fudic/diagnostics';
import { absolute, joinPosix, relativeTo, toPosix } from '../paths.js';
import { nearestWith, workspaceRoot } from '../workspace/discover.js';
import { resolveTarget } from '../workspace/target.js';
import { nodeReadIo, type ReadIo } from '../io.js';
import { EMPTY_PLAN, type AddOptions, type FileChange, type Plan } from '../types.js';

/** How every agent starts the server: the project's own `fudic-mcp`, through pnpm. */
const COMMAND = 'pnpm';
const ARGS = ['exec', 'fudic-mcp'];

/** The file every agent reads, and the line of it that names where the server is configured. */
const AGENTS_FILE = 'AGENTS.md';
const CONFIGURED_IN = /\(it is configured in [^)]*\)/u;

/** What `fudic new` writes for Claude Code besides `.mcp.json`: it only points at `AGENTS.md`. */
const CLAUDE_FILE = 'CLAUDE.md';

interface Agent {
  /** How the agent is called in what the command says. */
  readonly title: string;
  /** Its file, relative to the root. */
  readonly file: string;
  /** JSON: the key its servers hang from. Absent: TOML, Codex's `[mcp_servers.fudic]`. */
  readonly key?: string;
  /** `"type": "stdio"` in the entry, which its documentation writes. */
  readonly stdio?: boolean;
  /** `"cwd"`: the agent does not start the server in the project's folder unless told. */
  readonly cwd?: boolean;
  /** One line on what the agent asks before it starts the server. */
  readonly note?: string;
}

/** The agents and their files, as each one's documentation gave them in November 2026. */
export const AGENTS: Readonly<Record<string, Agent>> = {
  claude: { title: 'Claude Code', file: '.mcp.json', key: 'mcpServers', note: 'it asks you to approve the server the first time' },
  vscode: { title: 'VS Code (Copilot)', file: '.vscode/mcp.json', key: 'servers', stdio: true },
  cursor: { title: 'Cursor', file: '.cursor/mcp.json', key: 'mcpServers', stdio: true, note: 'turn the server on in Customize' },
  windsurf: { title: 'Windsurf', file: '.devin/mcp_config.json', key: 'mcpServers', note: 'press refresh in Customize, MCPs' },
  antigravity: { title: 'Antigravity', file: '.agents/mcp_config.json', key: 'mcpServers', cwd: true },
  gemini: { title: 'Gemini CLI', file: '.gemini/settings.json', key: 'mcpServers', cwd: true, note: 'in a folder it does not trust, run gemini trust first' },
  codex: { title: 'Codex', file: '.codex/config.toml', cwd: true, note: 'it reads a project file only in a trusted project' },
};

export function planAgent(name: string | undefined, opts: AddOptions, io: ReadIo = nodeReadIo()): Promise<Plan> {
  const agent = name === undefined ? undefined : AGENTS[name];
  if (agent === undefined) {
    return Promise.resolve({ ...EMPTY_PLAN, errors: [FUD0790({ ...(name === undefined ? {} : { agent: name }), agents: Object.keys(AGENTS) })] });
  }
  const resolvedRoot = rootOf(opts, io);
  if (typeof resolvedRoot !== 'string') return Promise.resolve({ ...EMPTY_PLAN, errors: resolvedRoot.errors });
  const root = resolvedRoot;
  const at = (file: string): string => joinPosix(relativeTo(opts.cwd, root) || '.', file).replace(/^\.\//u, '');
  const read = (file: string): string | undefined => (io.exists(absolute(opts.cwd, at(file))) ? io.read(absolute(opts.cwd, at(file))) : undefined);

  const file = at(agent.file);
  const before = read(agent.file);
  const written = agent.key === undefined ? toml(before, root, opts.force) : json(agent, before, root, opts.force);
  const where = `${agent.title} in ${file}`;
  if (written.kind === 'by-hand') {
    return Promise.resolve({
      ...EMPTY_PLAN,
      report: ['', `${file} is not plain JSON, so it is left as it is. Add the fudic server to its "${agent.key}":`, '', `  "fudic": ${JSON.stringify(entry(agent, root))}`],
    });
  }

  // The others that start the server too: `fudic new` configures Claude Code without asking.
  const others = Object.entries(AGENTS).filter(([key, other]) => key !== name && hasServer(other, read(other.file)));
  const changes: FileChange[] = [];
  const deletions: string[] = [];
  if (written.kind === 'text') changes.push(before === undefined ? { kind: 'create', path: file, contents: written.text } : { kind: 'modify', path: file, contents: written.text, before });
  if (opts.only) {
    for (const [key, other] of others) {
      const text = read(other.file)!;
      const left = withoutServer(other, text);
      if (left === null) deletions.push(at(other.file));
      else changes.push({ kind: 'modify', path: at(other.file), contents: left, before: text });
      // `CLAUDE.md` as `fudic new` wrote it says nothing but where `AGENTS.md` is.
      if (key === 'claude' && read(CLAUDE_FILE)?.trim() === `@${AGENTS_FILE}`) deletions.push(at(CLAUDE_FILE));
    }
  }

  // `AGENTS.md` says where the server is configured: the files that configure it afterwards.
  const agentsMd = read(AGENTS_FILE);
  const kept = opts.only ? [] : others.map(([, other]) => other.file);
  const configured = [...new Set([...kept, agent.file])].sort((a, b) => order(a) - order(b));
  const line = agentsMd?.replace(CONFIGURED_IN, `(it is configured in ${list(configured)})`);
  if (agentsMd !== undefined && line !== agentsMd) changes.push({ kind: 'modify', path: at(AGENTS_FILE), contents: line!, before: agentsMd });

  const othersSaid = list(others.map(([, other]) => `${other.title} (${at(other.file)})`));
  return Promise.resolve({
    ...EMPTY_PLAN,
    changes,
    deletions,
    report: [
      '',
      written.kind === 'kept'
        ? `The fudic MCP server is already configured for ${where}${written.differs ? ', as you left it: --force writes it anew' : ''}`
        : `Configured the fudic MCP server for ${where}`,
      ...(written.kind === 'text' && agent.cwd === true ? [`  it starts in ${root}: a path of this machine`] : []),
      ...(written.kind === 'text' && agent.note !== undefined ? [`  ${agent.note}`] : []),
      ...(others.length === 0
        ? []
        : opts.only
          ? ['', `Removed it from ${othersSaid}`]
          : ['', `Also configured for ${othersSaid}`, `  fudic add agent ${name} --only leaves ${agent.title} the only one`]),
      ...(written.kind === 'text' ? ['', 'Check it: ask the agent to call fudic_status'] : []),
    ],
  });
}

/** The root the file goes to: where `AGENTS.md` is, or else the workspace's or the project's. */
function rootOf(opts: AddOptions, io: ReadIo): string | { readonly errors: Plan['errors'] } {
  const agents = nearestWith(opts.cwd, AGENTS_FILE, io);
  if (agents !== null) return agents;
  const resolved = resolveTarget(opts, io);
  if (resolved.target === undefined) return { errors: resolved.errors };
  return workspaceRoot(resolved.target.path, io) ?? toPosix(resolved.target.path);
}

/** The agents' files in the order of `AGENTS`, Claude Code's first, as `fudic new` writes it. */
function order(file: string): number {
  return Object.values(AGENTS).findIndex((agent) => agent.file === file);
}

/** `a`, `a and b`, `a, b and c`. */
function list(files: readonly string[]): string {
  return files.length === 1 ? files[0]! : `${files.slice(0, -1).join(', ')} and ${files.at(-1)!}`;
}

/** The server's entry, in the shape the agent's documentation writes. */
function entry(agent: Agent, root: string): Record<string, unknown> {
  return { ...(agent.stdio === true ? { type: 'stdio' } : {}), command: COMMAND, args: ARGS, ...(agent.cwd === true ? { cwd: root } : {}) };
}

/** The file's JSON object, or `null` when it is not one. */
function objectOf(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The servers of a JSON file under `key`: `{}` when there are none, `null` when they are not an object. */
function serversOf(file: Record<string, unknown>, key: string): Record<string, unknown> | null {
  const servers = file[key];
  if (servers === undefined) return {};
  return servers !== null && typeof servers === 'object' && !Array.isArray(servers) ? (servers as Record<string, unknown>) : null;
}

/** The line of Codex's table. */
const TOML_TABLE = '[mcp_servers.fudic]';

/** Where Codex's table starts and ends, or `null` without it. */
function tableOf(lines: readonly string[]): { readonly at: number; readonly end: number } | null {
  const at = lines.findIndex((line) => line.trim() === TOML_TABLE);
  if (at === -1) return null;
  const next = lines.findIndex((line, i) => i > at && /^\s*\[/u.test(line));
  return { at, end: next === -1 ? lines.length : next };
}

/** Whether the agent's file starts the fudic server. */
function hasServer(agent: Agent, text: string | undefined): boolean {
  if (text === undefined) return false;
  if (agent.key === undefined) return tableOf(text.split(/\r?\n/u)) !== null;
  const file = objectOf(text);
  return file !== null && serversOf(file, agent.key)?.['fudic'] !== undefined;
}

/** The agent's file without the fudic server, or `null` when nothing else is left in it. */
function withoutServer(agent: Agent, text: string): string | null {
  if (agent.key === undefined) {
    const lines = text.split(/\r?\n/u);
    const { at, end } = tableOf(lines)!;
    const left = [...lines.slice(0, at), ...lines.slice(end)].join('\n').trim();
    return left === '' ? null : `${left}\n`;
  }
  const file = objectOf(text)!;
  const { fudic: _, ...servers } = serversOf(file, agent.key)!;
  const { [agent.key]: __, ...rest } = file;
  const left = Object.keys(servers).length === 0 ? rest : { ...rest, [agent.key]: servers };
  return Object.keys(left).length === 0 ? null : `${JSON.stringify(left, null, 2)}\n`;
}

type Written =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'kept'; readonly differs: boolean }
  | { readonly kind: 'by-hand' };

/** A JSON file with the `fudic` server among the others, or what is already there. */
function json(agent: Agent, before: string | undefined, root: string, force: boolean): Written {
  const key = agent.key!;
  const file = before === undefined ? {} : objectOf(before);
  const others = file === null ? null : serversOf(file, key);
  if (file === null || others === null) return { kind: 'by-hand' };
  const fudic = entry(agent, root);
  if (others['fudic'] !== undefined && !force) return { kind: 'kept', differs: JSON.stringify(others['fudic']) !== JSON.stringify(fudic) };
  return { kind: 'text', text: `${JSON.stringify({ ...file, [key]: { ...others, fudic } }, null, 2)}\n` };
}

/** Codex's TOML: a `[mcp_servers.fudic]` table at the end, or the one there replaced with `--force`. */
function toml(before: string | undefined, root: string, force: boolean): Written {
  const table = `${TOML_TABLE}\ncommand = "${COMMAND}"\nargs = [${ARGS.map((arg) => `"${arg}"`).join(', ')}]\ncwd = ${JSON.stringify(root)}\n`;
  if (before === undefined) return { kind: 'text', text: table };
  const lines = before.split(/\r?\n/u);
  const found = tableOf(lines);
  if (found === null) return { kind: 'text', text: `${before.trimEnd()}\n\n${table}` };
  const current = `${lines.slice(found.at, found.end).join('\n').trimEnd()}\n`;
  if (!force) return { kind: 'kept', differs: current !== table };
  const after = lines.slice(found.end).join('\n');
  return { kind: 'text', text: `${[...lines.slice(0, found.at), table.trimEnd()].join('\n')}\n${after === '' ? '' : `\n${after}`}` };
}
