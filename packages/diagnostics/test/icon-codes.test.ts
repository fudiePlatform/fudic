/** The three codes of the icons of the guide: what each message tells the author to do. */

import { describe, expect, it } from 'vitest';
import { FUD1640, FUD1641, FUD1642, FUD1643, FUD1644, span } from '../src/index.js';

const at = { span: span(1, 4) };

describe('the codes of the icons', () => {
  it('FUD1640 names the prop and shows the object to write', () => {
    const d = FUD1640({ ...at, tag: 'fud-icon', prop: 'name' });
    expect(d).toMatchObject({ severity: 'error', span: at.span });
    expect(d.message).toContain('"name" of <fud-icon>');
    expect(d.message).toContain('Record<string, Icon>');
  });

  it('FUD1641 says what the file lacks', () => {
    const of = (problem: 'name' | 'svg' | 'viewBox') => FUD1641({ file: 'icons/a.svg', problem }).message;
    expect(of('name')).toContain('lowercase');
    expect(of('svg')).toContain('<svg>');
    expect(of('viewBox')).toContain('viewBox');
  });

  it('FUD1643 says where the sprite goes', () => {
    expect(FUD1643({ ...at, problem: 'twice' }).message).toContain('keep one <link>');
    expect(FUD1643({ ...at, problem: 'outside-head' }).message).toContain('directly inside the <head> of one of them');
  });

  it('FUD1644 names the icon and the line to write', () => {
    const { message, severity } = FUD1644({ ...at, name: 'logo' });
    expect(severity).toBe('error');
    expect(message).toContain('the icon "logo"');
    expect(message).toContain('href="fudic:icons"');
  });

  it('FUD1642 lists the icons there are', () => {
    expect(FUD1642({ ...at, name: 'x', names: ['arrow', 'close'] }).message).toBe('there is no icon "x"; there are: arrow, close');
    expect(FUD1642({ ...at, name: 'x', names: [] }).message).toBe('there is no icon "x": the project has none');
  });
});
