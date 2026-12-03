/**
 * What the user approved, kept as they saw it (finding 47): the copy taken on approval and the
 * diff an expired approval shows against it. Real files, and the git of the machine.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diffApproved, keepApproved, signedFiles } from '../src/approved.js';
import { tempDir } from './helpers.js';

const PIECE = 'src/components/app-a/app-a.fud';
const SPEC = 'src/components/app-a/app-a.fudspec';
const FIXTURE = 'src/components/app-a/app-a.fixture.ts';

let dir: ReturnType<typeof tempDir>;
const put = (file: string, text: string): void => {
  mkdirSync(dirname(join(dir.root, file)), { recursive: true });
  writeFileSync(join(dir.root, file), text);
};

beforeEach(() => {
  dir = tempDir();
});
afterEach(() => dir.dispose());

describe('the files an approval signs', () => {
  it('are the .fudspec and the fixture of the piece', () => {
    expect(signedFiles(PIECE)).toEqual([SPEC, FIXTURE]);
  });
});

describe('keepApproved', () => {
  it('copies what is there under .fudic/approved, and leaves out what is not', () => {
    put(SPEC, 'component app-a\n');
    keepApproved(dir.root, PIECE);
    expect(readFileSync(join(dir.root, '.fudic/approved', SPEC), 'utf8')).toBe('component app-a\n');
    expect(existsSync(join(dir.root, '.fudic/approved', FIXTURE))).toBe(false);
  });
});

describe('diffApproved', () => {
  it('no copy kept: null', () => {
    put(SPEC, 'component app-a\n');
    expect(diffApproved(dir.root, PIECE)).toBeNull();
  });

  it('a changed file: the diff of git, the copy before and the file now', () => {
    put(SPEC, 'component app-a\n\ncriterion old\n');
    put(FIXTURE, 'export default {};\n');
    keepApproved(dir.root, PIECE);
    put(SPEC, 'component app-a\n\ncriterion new\n');
    const diff = diffApproved(dir.root, PIECE)!;
    expect(diff).toContain('-criterion old');
    expect(diff).toContain('+criterion new');
    expect(diff).not.toContain('fixture');
  });

  it('nothing to show — the same files, or a file gone that git cannot read —: null', () => {
    put(SPEC, 'component app-a\n');
    keepApproved(dir.root, PIECE);
    expect(diffApproved(dir.root, PIECE)).toBeNull();
    rmSync(join(dir.root, SPEC));
    expect(diffApproved(dir.root, PIECE)).toBeNull();
  });

  it('without git: null', () => {
    put(SPEC, 'component app-a\n');
    keepApproved(dir.root, PIECE);
    put(SPEC, 'component app-a\n\ncriterion new\n');
    expect(
      diffApproved(dir.root, PIECE, () => {
        throw new Error('spawn git ENOENT');
      }),
    ).toBeNull();
    const path = process.env['PATH'];
    try {
      process.env['PATH'] = '';
      expect(diffApproved(dir.root, PIECE)).toBeNull();
    } finally {
      process.env['PATH'] = path;
    }
  });
});
