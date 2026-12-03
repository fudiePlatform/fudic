/**
 * Finding CLI-20 — `fudic add agent <agent>`: the file where a coding agent finds the fudic MCP
 * server, the agents configured before said, and `--only` to leave one.
 */

import { describe, expect, it } from 'vitest';
import { run } from '../src/run.js';
import { parseArgs } from '../src/args.js';
import { captureStreams, MemoryFs, RecordingRunner } from './helpers.js';

const ROOT = '/w';
const APP = `${ROOT}/shop`;
const AGENTS_MD = 'This is a fudic project.\nUse the fudic MCP server (it is configured in .mcp.json): call fudic_status first.\n';
const CLAUDE_MCP = '{ "mcpServers": { "fudic": { "command": "pnpm", "args": ["exec", "fudic-mcp"] } } }\n';

/** An app as `fudic new` leaves it: its config, and the files of Claude Code. */
function shop(extra: Record<string, string> = {}): MemoryFs {
  return new MemoryFs(
    {
      'shop/fudic.json': '{ "id": "shop" }',
      'shop/package.json': '{ "name": "shop" }',
      'shop/AGENTS.md': AGENTS_MD,
      'shop/CLAUDE.md': '@AGENTS.md\n',
      'shop/.mcp.json': CLAUDE_MCP,
      ...extra,
    },
    ROOT,
  );
}

async function cli(fs: MemoryFs, ...argv: string[]): Promise<{ code: number; out: string; err: string }> {
  const capture = captureStreams();
  const code = await run([...argv, '--cwd', APP], { readIo: fs, writeIo: fs, runner: new RecordingRunner(), streams: capture.streams });
  return { code, out: capture.stdout(), err: capture.stderr() };
}

/** The `/w` of the test, as the plan writes it on this platform (with its drive on Windows). */
function cwdOf(fs: MemoryFs): string {
  return JSON.parse(fs.at('shop/.gemini/settings.json')).mcpServers.fudic.cwd as string;
}

describe('fudic add agent (CLI-20)', () => {
  it("writes the agent's file, says Claude Code is configured too, and names both in AGENTS.md", async () => {
    const fs = shop();
    const { code, out } = await cli(fs, 'add', 'agent', 'cursor');
    expect(code).toBe(0);
    expect(JSON.parse(fs.at('shop/.cursor/mcp.json'))).toEqual({ mcpServers: { fudic: { type: 'stdio', command: 'pnpm', args: ['exec', 'fudic-mcp'] } } });
    expect(fs.at('shop/.mcp.json')).toBe(CLAUDE_MCP);
    expect(fs.at('shop/AGENTS.md')).toContain('(it is configured in .mcp.json and .cursor/mcp.json)');
    expect(out).toBe(`
Configured the fudic MCP server for Cursor in .cursor/mcp.json
  turn the server on in Customize

Also configured for Claude Code (.mcp.json)
  fudic add agent cursor --only leaves Cursor the only one

Check it: ask the agent to call fudic_status
`);
  });

  it("--only takes the server out of the others, and deletes Claude Code's files when nothing else is in them", async () => {
    const fs = shop({ 'shop/.cursor/mcp.json': '{ "mcpServers": { "fudic": {}, "other": { "command": "x" } } }' });
    const { out } = await cli(fs, 'add', 'agent', 'gemini', '--only');
    expect(fs.paths()).not.toContain('shop/.mcp.json');
    expect(fs.paths()).not.toContain('shop/CLAUDE.md');
    // Another server in the file stays.
    expect(JSON.parse(fs.at('shop/.cursor/mcp.json'))).toEqual({ mcpServers: { other: { command: 'x' } } });
    expect(fs.at('shop/AGENTS.md')).toContain('(it is configured in .gemini/settings.json)');
    expect(out).toContain('Removed it from Claude Code (.mcp.json) and Cursor (.cursor/mcp.json)\n');
    expect(cwdOf(fs)).toMatch(/\/w\/shop$/u);
    expect(out).toContain(`  it starts in ${cwdOf(fs)}: a path of this machine\n  in a folder it does not trust, run gemini trust first\n`);
  });

  it('keeps a CLAUDE.md somebody wrote, and the keys of a file around its servers', async () => {
    const fs = shop({ 'shop/CLAUDE.md': '@AGENTS.md\nMore.\n', 'shop/.mcp.json': '{ "mcpServers": { "fudic": {} }, "x": 1 }' });
    await cli(fs, 'add', 'agent', 'windsurf', '--only');
    expect(fs.at('shop/CLAUDE.md')).toBe('@AGENTS.md\nMore.\n');
    expect(JSON.parse(fs.at('shop/.mcp.json'))).toEqual({ x: 1 });
  });

  it('adds to a JSON file and keeps the rest of it', async () => {
    const fs = shop({ 'shop/.vscode/mcp.json': '{ "servers": { "other": {} }, "inputs": [] }' });
    await cli(fs, 'add', 'agent', 'vscode');
    expect(JSON.parse(fs.at('shop/.vscode/mcp.json'))).toEqual({
      servers: { other: {}, fudic: { type: 'stdio', command: 'pnpm', args: ['exec', 'fudic-mcp'] } },
      inputs: [],
    });
  });

  it('an agent already configured changes nothing; one left by hand is kept unless --force', async () => {
    const fs = shop();
    const same = await cli(fs, 'add', 'agent', 'claude');
    expect(same.out).toBe('\nThe fudic MCP server is already configured for Claude Code in .mcp.json\n');
    expect(fs.at('shop/.mcp.json')).toBe(CLAUDE_MCP);
    const edited = shop({ 'shop/.mcp.json': '{ "mcpServers": { "fudic": { "command": "npx" } } }' });
    expect((await cli(edited, 'add', 'agent', 'claude')).out).toContain('in .mcp.json, as you left it: --force writes it anew\n');
    await cli(edited, 'add', 'agent', 'claude', '--force');
    expect(JSON.parse(edited.at('shop/.mcp.json')).mcpServers.fudic.command).toBe('pnpm');
  });

  it('a file that is not plain JSON is left alone, with the entry to paste', async () => {
    const fs = shop({ 'shop/.vscode/mcp.json': '// mine\n{ "servers": {} }' });
    const { out } = await cli(fs, 'add', 'agent', 'vscode');
    expect(fs.at('shop/.vscode/mcp.json')).toBe('// mine\n{ "servers": {} }');
    expect(out).toContain('.vscode/mcp.json is not plain JSON, so it is left as it is. Add the fudic server to its "servers":\n');
    expect(out).toContain('  "fudic": {"type":"stdio","command":"pnpm","args":["exec","fudic-mcp"]}\n');
    for (const bad of ['[]', '{ "servers": [] }']) {
      const other = shop({ 'shop/.vscode/mcp.json': bad });
      expect((await cli(other, 'add', 'agent', 'vscode')).out).toContain('is not plain JSON');
    }
  });

  it("Codex: a TOML table at the end of its file, replaced with --force, taken out with --only", async () => {
    const fs = shop({ 'shop/.codex/config.toml': 'model = "x"\n' });
    await cli(fs, 'add', 'agent', 'codex');
    const toml = fs.at('shop/.codex/config.toml');
    expect(toml).toMatch(/^model = "x"\n\n\[mcp_servers\.fudic\]\ncommand = "pnpm"\nargs = \["exec", "fudic-mcp"\]\ncwd = ".*\/w\/shop"\n$/u);
    expect((await cli(fs, 'add', 'agent', 'codex')).out).toContain('already configured for Codex in .codex/config.toml\n');

    const edited = shop({ 'shop/.codex/config.toml': '[mcp_servers.fudic]\ncommand = "npx"\n\n[other]\na = 1\n' });
    expect((await cli(edited, 'add', 'agent', 'codex')).out).toContain('as you left it');
    await cli(edited, 'add', 'agent', 'codex', '--force');
    expect(edited.at('shop/.codex/config.toml')).toMatch(/^\[mcp_servers\.fudic\]\ncommand = "pnpm"\n.*\n.*\n\n\[other\]\na = 1\n$/u);

    await cli(edited, 'add', 'agent', 'claude', '--only');
    expect(edited.at('shop/.codex/config.toml')).toBe('[other]\na = 1\n');
    const alone = shop({ 'shop/.codex/config.toml': '[mcp_servers.fudic]\ncommand = "pnpm"\n' });
    await cli(alone, 'add', 'agent', 'codex', '--force');
    expect(alone.at('shop/.codex/config.toml')).toMatch(/^\[mcp_servers\.fudic\]\ncommand = "pnpm"\nargs = .*\ncwd = .*\n$/u);
    await cli(alone, 'add', 'agent', 'claude', '--only');
    expect(alone.paths()).not.toContain('shop/.codex/config.toml');
    const fresh = shop();
    await cli(fresh, 'add', 'agent', 'codex');
    expect(fresh.at('shop/.codex/config.toml')).toMatch(/^\[mcp_servers\.fudic\]\n/u);
  });

  it('without an AGENTS.md: at the root of the workspace, or of the project', async () => {
    const ws = new MemoryFs(
      { 'pnpm-workspace.yaml': "packages:\n  - 'shop'\n", 'shop/fudic.json': '{ "id": "shop" }', 'shop/package.json': '{ "name": "shop" }' },
      ROOT,
    );
    expect((await cli(ws, 'add', 'agent', 'claude')).out).toContain('for Claude Code in ../.mcp.json\n');
    expect(ws.paths()).toContain('.mcp.json');
    const solo = new MemoryFs({ 'shop/fudic.json': '{ "id": "shop" }', 'shop/package.json': '{ "name": "shop" }' }, ROOT);
    await cli(solo, 'add', 'agent', 'claude');
    expect(solo.paths()).toContain('shop/.mcp.json');
    const nowhere = new MemoryFs({}, ROOT);
    expect((await cli(nowhere, 'add', 'agent', 'claude')).code).not.toBe(0);
  });

  it('an agent it does not know, or none, is FUD0790; --only goes with agent alone', async () => {
    const fs = shop();
    const said = async (...argv: string[]): Promise<string> => { const r = await cli(fs, ...argv); return r.out + r.err; };
    expect(await said('add', 'agent', 'copilot')).toContain('FUD0790: fudic add agent does not know "copilot": it writes the MCP file of claude, vscode, cursor');
    expect(await said('add', 'agent')).toContain('FUD0790: fudic add agent needs the agent to configure');
    const parsed = parseArgs(['add', 'forms', '--only']);
    expect(parsed.kind).toBe('error');
  });
});
