/** SDD-94 §4.1, criterion 2: the connector of a target, from the project's own `node_modules`, speaking this `CONTRACT`. */

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTRACT, importFromProject, packageDir } from '../src/index.js';
import { AVAILABLE_TARGETS, connectorFor, connectorPackage, installCommand, KNOWN_TARGETS, type ConnectorLookup } from '../src/host.js';
import { tempDir, write } from './helpers.js';

/** A connector module exporting `connector` with `target` and, unless `null`, `contract`. */
const MODULE = (target: string, contract: unknown = CONTRACT): string =>
  `export const connector = { target: ${JSON.stringify(target)}, ${contract === null ? '' : `contract: ${JSON.stringify(contract)}, `}schema: {} };\n`;

/** A package.json, with `version` unless it is `null`. */
const manifest = (fields: Record<string, unknown>, version: string | null = '1.2.0'): string =>
  JSON.stringify(version === null ? fields : { version, ...fields });

/** The code, and whether the lookup says it is a connector for another contract, which must agree. */
const codeOf = (found: ConnectorLookup): string | undefined => {
  if (!('diagnostic' in found)) return undefined;
  expect(found.otherContract).toBe(found.diagnostic.code === 'FUD1630');
  return found.diagnostic.code;
};
const messageOf = (found: ConnectorLookup): string => ('diagnostic' in found ? found.diagnostic.message : '');
const targetOf = (found: ConnectorLookup): string | undefined => ('connector' in found ? found.connector.target : undefined);

describe('the targets', () => {
  it('cloudflare has a connector; static needs none', () => {
    expect(KNOWN_TARGETS).toEqual(['cloudflare']);
    expect(AVAILABLE_TARGETS).toEqual(['static', 'cloudflare']);
    expect(installCommand('cloudflare')).toBe('fudic add cloudflare');
  });

  it("the package of a target: fudic's under @fudic/, any other is its own name", () => {
    expect(connectorPackage('cloudflare')).toBe('@fudic/cloudflare');
    expect(connectorPackage('fudic-netlify')).toBe('fudic-netlify');
    expect(connectorPackage('@acme/fudic-netlify')).toBe('@acme/fudic-netlify');
  });

  it('the contract this copy speaks is 1', () => {
    expect(CONTRACT).toBe(1);
  });
});

describe('packageDir', () => {
  it('the nearest node_modules up the tree', () => {
    const root = tempDir('pkg');
    write(root, { 'node_modules/@fudic/x/package.json': '{}', 'apps/a/src/.keep': '' });
    expect(packageDir(join(root, 'apps', 'a', 'src'), '@fudic/x')).toBe(join(root, 'node_modules', '@fudic', 'x'));
  });

  it('a folder without package.json is no package; up to the root, undefined', () => {
    const root = tempDir('pkg-none');
    write(root, { 'node_modules/@fudic/nothing-here-94/.keep': '' });
    expect(packageDir(root, '@fudic/nothing-here-94')).toBeUndefined();
  });
});

describe('connectorFor', () => {
  it('a known target not installed: FUD1615 with the command that installs it', async () => {
    const found = await connectorFor('cloudflare', tempDir('missing'));
    expect(codeOf(found)).toBe('FUD1615');
    expect(messageOf(found)).toContain('fudic add cloudflare');
  });

  it('a target nobody publishes: FUD0447 with the ones that exist', async () => {
    const found = await connectorFor('netlifyy-94', tempDir('unknown'));
    expect(codeOf(found)).toBe('FUD0447');
    expect(messageOf(found)).toContain("connector 'netlifyy-94' is not available");
    expect(messageOf(found)).toContain('cloudflare');
  });

  it('loads the import of exports["."], with the name and version of its package', async () => {
    const root = tempDir('obj');
    write(root, {
      'node_modules/obj94/package.json': manifest({ name: 'obj94', exports: { '.': { import: './dist/a.mjs' } } }),
      'node_modules/obj94/dist/a.mjs': MODULE('obj94'),
    });
    const found = await connectorFor('obj94', root);
    expect(targetOf(found)).toBe('obj94');
    expect('package' in found && found.package).toEqual({ name: 'obj94', version: '1.2.0' });
  });

  it('a fudic connector is named by its package, not its target', async () => {
    const root = tempDir('fudic');
    write(root, {
      'node_modules/@fudic/cloudflare/package.json': manifest({ main: './m.mjs' }, '0.0.1'),
      'node_modules/@fudic/cloudflare/m.mjs': MODULE('cloudflare'),
    });
    const found = await connectorFor('cloudflare', root);
    expect('package' in found && found.package).toEqual({ name: '@fudic/cloudflare', version: '0.0.1' });
  });

  it('a package.json without version: version is empty', async () => {
    const root = tempDir('nover');
    write(root, {
      'node_modules/nover94/package.json': manifest({ main: './m.mjs' }, null),
      'node_modules/nover94/m.mjs': MODULE('nover94'),
    });
    const found = await connectorFor('nover94', root);
    expect('package' in found && found.package).toEqual({ name: 'nover94', version: '' });
  });

  it('exports["."] as a string, main, or index.js', async () => {
    const root = tempDir('entries');
    write(root, {
      'node_modules/str94/package.json': manifest({ exports: { '.': './s.mjs' } }),
      'node_modules/str94/s.mjs': MODULE('str94'),
      'node_modules/main94/package.json': manifest({ main: './m.mjs' }),
      'node_modules/main94/m.mjs': MODULE('main94'),
      'node_modules/bare94/package.json': manifest({ type: 'module' }),
      'node_modules/bare94/index.js': MODULE('bare94'),
      // exports without "." falls to main.
      'node_modules/sub94/package.json': manifest({ exports: { './x': './x.mjs' }, main: './m.mjs' }),
      'node_modules/sub94/m.mjs': MODULE('sub94'),
      // "." without import falls to main.
      'node_modules/req94/package.json': manifest({ exports: { '.': { require: './r.cjs' } }, main: './m.mjs' }),
      'node_modules/req94/m.mjs': MODULE('req94'),
    });
    for (const target of ['str94', 'main94', 'bare94', 'sub94', 'req94']) {
      expect(targetOf(await connectorFor(target, root))).toBe(target);
    }
  });

  it('a connector of another package, scoped or not, by its package name', async () => {
    const root = tempDir('third');
    write(root, {
      'node_modules/@acme/fudic-host94/package.json': manifest({ exports: { '.': './a.mjs' } }),
      'node_modules/@acme/fudic-host94/a.mjs': MODULE('@acme/fudic-host94'),
    });
    const found = await connectorFor('@acme/fudic-host94', root);
    expect(targetOf(found)).toBe('@acme/fudic-host94');
    expect('package' in found && found.package.name).toBe('@acme/fudic-host94');
  });

  it("importFromProject: a platform's tool as the project installed it, exports[\".\"].default too; undefined without it", async () => {
    const root = tempDir('tool');
    write(root, {
      'node_modules/tool94/package.json': JSON.stringify({ exports: { '.': { types: './t.d.ts', default: './t.mjs' } } }),
      'node_modules/tool94/t.mjs': 'export const name = "tool94";\n',
    });
    expect(await importFromProject(root, 'tool94')).toMatchObject({ name: 'tool94' });
    expect(await importFromProject(root, 'none94')).toBeUndefined();
  });

  it("a package without a connector, or with another target's: FUD0447", async () => {
    const root = tempDir('wrong');
    write(root, {
      'node_modules/none94/package.json': manifest({ main: './m.mjs' }),
      'node_modules/none94/m.mjs': 'export const other = 1;\n',
      'node_modules/other94/package.json': manifest({ main: './m.mjs' }),
      'node_modules/other94/m.mjs': MODULE('cloudflare'),
    });
    for (const target of ['none94', 'other94']) {
      expect(codeOf(await connectorFor(target, root))).toBe('FUD0447');
    }
  });
});

describe('FUD1630: a connector of another contract', () => {
  const root = tempDir('contract');
  write(root, {
    'node_modules/old94/package.json': manifest({ main: './m.mjs' }),
    'node_modules/old94/m.mjs': 'export const adapter = { target: "old94", schema: {} };\n',
    'node_modules/none94/package.json': manifest({ main: './m.mjs' }),
    'node_modules/none94/m.mjs': MODULE('none94', null),
    'node_modules/text94/package.json': manifest({ main: './m.mjs' }),
    'node_modules/text94/m.mjs': MODULE('text94', '1'),
    'node_modules/newer94/package.json': manifest({ main: './m.mjs' }),
    'node_modules/newer94/m.mjs': MODULE('newer94', CONTRACT + 1),
    'node_modules/older94/package.json': manifest({ main: './m.mjs' }, null),
    'node_modules/older94/m.mjs': MODULE('older94', 0),
  });

  it('exports `adapter`: written for the contract without a number, 0; update the connector', async () => {
    const found = await connectorFor('old94', root);
    expect(codeOf(found)).toBe('FUD1630');
    expect(messageOf(found)).toBe(`connector old94 1.2.0 speaks contract 0 and this fudic speaks ${CONTRACT}: update old94`);
  });

  it('no `contract`, or one that is not a number: contract 0', async () => {
    for (const target of ['none94', 'text94']) {
      const found = await connectorFor(target, root);
      expect(codeOf(found)).toBe('FUD1630');
      expect(messageOf(found)).toBe(`connector ${target} 1.2.0 speaks contract 0 and this fudic speaks ${CONTRACT}: update ${target}`);
    }
  });

  it('a higher number: update fudic', async () => {
    const found = await connectorFor('newer94', root);
    expect(messageOf(found)).toBe(`connector newer94 1.2.0 speaks contract ${CONTRACT + 1} and this fudic speaks ${CONTRACT}: update fudic`);
  });

  it('a lower number, from a package without version: the version is left out', async () => {
    const found = await connectorFor('older94', root);
    expect(messageOf(found)).toBe(`connector older94 speaks contract 0 and this fudic speaks ${CONTRACT}: update older94`);
  });

  it('the contract is checked before the target', async () => {
    write(root, {
      'node_modules/mixed94/package.json': manifest({ main: './m.mjs' }),
      'node_modules/mixed94/m.mjs': MODULE('cloudflare', 7),
    });
    expect(codeOf(await connectorFor('mixed94', root))).toBe('FUD1630');
  });
});
