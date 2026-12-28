/**
 * The catalogue of what fudic.dev offers to agents, in Agentic Resource Discovery 1.0
 * (https://agenticresourcediscovery.org/spec/): the Fudic MCP server.
 *
 * The server is a package that runs on the developer's machine, so its card has no `remotes`:
 * there is no address to connect to, and the guide says how to install it.
 */

import { readFileSync } from 'node:fs';
import { SITE } from './pages';

const GUIDE = `${SITE}/mcp/`;

export function ardOf(): string {
  const { name, version } = JSON.parse(
    readFileSync(new URL('../../packages/mcp/package.json', import.meta.url), 'utf8'),
  ) as { readonly name: string; readonly version: string };
  const manifest = {
    specVersion: '1.0',
    host: { displayName: 'Fudic', documentationUrl: `${SITE}/docs/getting-started` },
    entries: [
      {
        identifier: 'urn:air:fudic.dev:fudic:mcp',
        displayName: 'Fudic MCP server',
        type: 'application/mcp-server-card+json',
        version,
        description:
          'Teaches an agent Fudic, a Backend for Frontend built on Web Components, and checks what it writes with the ' +
          `project's own compiler. It runs locally, inside the project, from the npm package ${name}: there is no hosted ` +
          `endpoint. How to install and connect it: ${GUIDE}`,
        tags: ['web-components', 'declarative-shadow-dom', 'bff', 'typescript', 'mcp'],
        representativeQueries: [
          'build a web app with web components',
          'create a Fudic component',
          'write acceptance criteria for a component',
          'render web components on the server with Declarative Shadow DOM',
          'check a .fud file for errors',
        ],
        data: {
          $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
          name: 'dev.fudic/mcp',
          version,
          title: 'Fudic MCP server',
          description: 'Teaches an agent Fudic and checks its code. Runs locally, inside the project.',
          websiteUrl: GUIDE,
          repository: { url: 'https://github.com/fudiePlatform/fudic', source: 'github', subfolder: 'packages/mcp' },
          _meta: {
            'dev.fudic/package': { registryType: 'npm', identifier: name, version, transport: 'stdio', command: 'fudic-mcp' },
          },
        },
      },
    ],
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
