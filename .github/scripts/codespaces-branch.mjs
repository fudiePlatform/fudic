// The tree of the `codespaces` branch, which the tutorials' "Open in Codespaces" links open:
// `tutorials/` as it is in main, and one dev container for each. Written here, once, and
// generated: nobody edits that branch.
//
// A branch of its own because the tutorials have to be alone: inside this repo, `pnpm install`
// in one of them installs the whole workspace, and the codespace would clone all of it.
//
// Argument: the empty folder to write into.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';

const out = process.argv[2];
if (out === undefined) throw new Error('usage: codespaces-branch.mjs <folder>');

const files = execFileSync('git', ['ls-files', '-z', 'tutorials'], { encoding: 'utf8' }).split('\0').filter(Boolean);
for (const file of files) {
  mkdirSync(dirname(join(out, file)), { recursive: true });
  cpSync(file, join(out, file));
}

const { packageManager } = JSON.parse(readFileSync('package.json', 'utf8'));
const pnpm = packageManager.split('+')[0];

for (const slug of [...new Set(files.map((file) => file.split('/')[1]))]) {
  const dir = `tutorials/${slug}`;
  const { devDependencies } = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'));
  const page = `${dir}/src/routes/index.fud`;
  const container = {
    name: `Fudic tutorial: ${slug}`,
    image: 'mcr.microsoft.com/devcontainers/typescript-node:22-bookworm',
    workspaceFolder: `/workspaces/fudic/${dir}`,
    onCreateCommand: `npm install -g ${pnpm} @fudic/cli@${devDependencies['@fudic/cli']}`,
    updateContentCommand: 'pnpm install',
    postAttachCommand: 'pnpm dev',
    forwardPorts: [5173],
    // A tab of its own: the page's headers let nobody frame it, the editor's preview included.
    portsAttributes: { 5173: { label: 'The app', onAutoForward: 'openBrowserOnce' } },
    customizations: {
      vscode: { extensions: ['fudic.fudic-vscode'] },
      ...(existsSync(page) ? { codespaces: { openFiles: [page] } } : {}),
    },
  };
  const file = join(out, '.devcontainer', slug, 'devcontainer.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(container, null, 2)}\n`);
}

writeFileSync(
  join(out, 'README.md'),
  '# Fudic tutorials, for GitHub Codespaces\n\nGenerated from [`main`](https://github.com/fudiePlatform/fudic/tree/main/tutorials) by `.github/scripts/codespaces-branch.mjs`. Do not edit it here.\n',
);
