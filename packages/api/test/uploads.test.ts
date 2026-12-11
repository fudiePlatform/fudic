/**
 * SDD-92 §3.2: what the functions of a `.fudapi` receive as files, for `deploy.json` — whether a
 * call may carry one, and every `max-size` a slot declares, in bytes, by where it is written.
 */

import { describe, expect, it } from 'vitest';
import { uploadsOf } from '../src/index.js';
import { check } from './project.js';

const lines = (...l: string[]): string => l.join('\n');

/** `uploadsOf` of `text`, which must validate. */
function uploads(text: string, id = 'components/x') {
  const { source, index, diagnostics } = check(text, { id });
  expect(diagnostics.map((d) => d.message)).toEqual([]);
  return uploadsOf(source, index);
}

describe('uploadsOf', () => {
  it('no function, or none with a file: nothing to receive', () => {
    expect(uploads(lines('type Doc', '  a  str', ''))).toEqual({ files: false, limits: [] });
    expect(uploads(lines('put save', '  name  str', '', 'get grab', '  id  i32', '  -> file', ''))).toEqual({ files: false, limits: [] });
  });

  it('a body argument that is a file, or reaches one through a type: files, and no limit without max-size', () => {
    expect(uploads(lines('put save', '  avatar  file', ''))).toEqual({ files: true, limits: [] });
    expect(uploads(lines('patch touch', '  doc  Doc', '', 'type Doc', '  att  file?', ''))).toEqual({ files: true, limits: [] });
  });

  it('a form field, at any depth of its groups, with the bytes of its max-size and its path in the call', () => {
    const text = lines(
      'form up',
      '  photo  file',
      '    max-size 2mb',
      '  plain  file',
      '  name   str',
      '    max-length 3',
      '  perfil  group',
      '    avatar  file',
      '      max-size 500kb',
      '',
      'post send',
      '  form up',
      '',
    );
    expect(uploads(text, 'routes/alta')).toEqual({
      files: true,
      limits: [
        { field: 'routes/alta send.photo', bytes: 2 * 1024 * 1024 },
        { field: 'routes/alta send.perfil.avatar', bytes: 500 * 1024 },
      ],
    });
  });

  it('a file[] says its max-size once for all its elements', () => {
    const text = lines('form up', '  docs  file[]', '    max-size 300mb', '', 'post send', '  form up', '');
    expect(uploads(text).limits).toEqual([{ field: 'components/x send.docs', bytes: 300 * 1024 * 1024 }]);
  });

  it('a form with no file makes no call carry one', () => {
    expect(uploads(lines('form up', '  name  str', '', 'post send', '  form up', ''))).toEqual({ files: false, limits: [] });
  });

  it('every function of the file, each by its name', () => {
    const text = lines(
      'form a',
      '  f  file',
      '    max-size 1mb',
      '',
      'form b',
      '  g  file',
      '    max-size 3mb',
      '',
      'post one',
      '  form a',
      '',
      'post two',
      '  form b',
      '',
    );
    expect(uploads(text).limits).toEqual([
      { field: 'components/x one.f', bytes: 1024 * 1024 },
      { field: 'components/x two.g', bytes: 3 * 1024 * 1024 },
    ]);
  });
});
