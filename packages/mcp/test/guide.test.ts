/** The guide on its own: topics, codes, and where it is read from. */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { explain } from '@fudic/diagnostics/explain';
import { Guide, TOPICS, guideDir, sectionName, sectionsOf } from '../src/guide.js';
import { Session } from '../src/session.js';

describe('guideDir', () => {
  it('is guide/ beside src/ (and beside dist/ once built)', () => {
    expect(guideDir().replace(/\\/gu, '/')).toMatch(/\/packages\/mcp\/guide\/$/u);
    expect(guideDir(pathToFileURL('/pkg/dist/guide.js').href).replace(/\\/gu, '/')).toMatch(/\/pkg\/guide\/$/u);
  });
});

describe('Guide.read', () => {
  const guide = new Guide();

  it('has the ten topics, in order: config last (SDD-84 §3.9)', () => {
    expect(TOPICS).toEqual(['overview', 'workflow', 'components', 'pages', 'view', 'fudapi', 'fudspec', 'testing', 'html-css', 'config']);
  });

  it('takes a topic in any case and with spaces around', () => {
    const result = guide.read('  Components ');
    expect('page' in result && result.page.topic).toBe('components');
  });

  it('related: the topics it names between backticks, never itself', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fudic-guide-'));
    try {
      for (const t of TOPICS) writeFileSync(join(dir, `${t}.md`), `# ${t}\r\n`);
      writeFileSync(join(dir, 'view.md'), '# view\r\nSee `pages` and `overview`, and `view` itself; pages without backticks.\r\n');
      const own = new Guide(`${dir}/`);
      const result = own.read('view');
      if (!('page' in result)) throw new Error('expected a page');
      expect(result.page).toEqual({ topic: 'view', related: ['overview', 'pages'], sections: [], body: '# view\nSee `pages` and `overview`, and `view` itself; pages without backticks.\n' });
      // Read once: a change on disk is not seen by the same guide.
      writeFileSync(join(dir, 'view.md'), 'changed');
      expect(own.read('view')).toEqual(result);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a code: its parts, its body, and the topics that name it', () => {
    const result = guide.read('fud0540');
    if (!('page' in result)) throw new Error('expected a page');
    const explained = explain('FUD0540')!;
    expect(result.page).toEqual({
      topic: 'FUD0540',
      related: TOPICS.filter((t) => readFileSync(join(guideDir(), `${t}.md`), 'utf8').includes('FUD0540')),
      body: `# FUD0540 — ${explained.title}\n**error**\n\n${explained.why}\n\n**Fix:** ${explained.fix!}\n`,
      title: explained.title,
      severity: 'error',
      why: explained.why,
      fix: explained.fix,
    });
    expect(result.page.related.length).toBeGreaterThan(0);
  });

  it('a retired code says what replaced it, and has no fix', () => {
    const result = guide.read('FUD0050');
    if (!('page' in result)) throw new Error('expected a page');
    const explained = explain('FUD0050')!;
    expect(result.page.severity).toBe('retired');
    expect(result.page.replacedBy).toBe(explained.replacedBy);
    expect(result.page).not.toHaveProperty('fix');
    expect(result.page.body).toContain(`**Replaced by:** ${explained.replacedBy!}`);
  });

  it('a TypeScript code, in any case', () => {
    const result = guide.read('ts2322');
    expect('page' in result && result.page).toMatchObject({ topic: 'TS2322', related: [] });
  });

  it.each([['FUD9999'], ['react'], ['FUD05'], ['']])('%j is not a topic: FUD1403', (asked) => {
    const result = guide.read(asked);
    if (!('error' in result)) throw new Error('expected an error');
    expect(result.error.code).toBe('FUD1403');
    expect(result.error.message).toContain(TOPICS.join(', '));
  });
});

describe('the overview explains the policy and Baseline, in both languages (SDD-83 criterion 36)', () => {
  it('the two keys of fudic.json, the comments and what to do with a FUD1524', () => {
    for (const [file, diagnostics] of [['overview.md', '## Diagnostics'], [join('es', 'overview.md'), '## Diagnósticos']] as const) {
      const text = readFileSync(join(guideDir(), file), 'utf8');
      expect(text).toContain(diagnostics);
      expect(text).toContain('## Baseline');
      expect(text).toContain('"diagnostics": {');
      expect(text).toContain('"baseline": { "target": "widely", "allow": ["popover"] }');
      expect(text).toContain('fud-disable-next-line FUD1380');
      expect(text).toContain('FUD1524');
      expect(text).toContain('@supports (field-sizing: content)');
    }
  });
});

/** Finding 119: a topic is read whole once, and then by its sections. */
describe('the sections of a topic', () => {
  const BODY = [
    '# demo',
    '',
    'Intro.',
    '',
    '## First part',
    '',
    'It says **one** thing: `a. b` stays whole. Then more.',
    '',
    '```md',
    '## Not a heading',
    '```',
    '',
    '### A sub-part',
    '',
    '| a table | first |',
    '',
    'Its prose, see `pages#layouts` and `demo#first-part`.',
    '',
    '## Instead of… (React habits)',
    '',
    '| only | a table |',
    '',
    '## Long',
    '',
    `- ${'word '.repeat(40)}end. Next.`,
    '',
  ].join('\n');

  it('names a heading in lower case with its words joined by -', () => {
    expect(sectionName('Instead of… (React habits)')).toBe('instead-of-react-habits');
    expect(sectionName('### 1. Criteria: ask')).toBe('1-criteria-ask');
  });

  it('cuts at the headings of level 2 and 3 outside code, each to the next of its level or above', () => {
    const sections = sectionsOf(BODY);
    expect(sections.map((s) => s.name)).toEqual(['first-part', 'a-sub-part', 'instead-of-react-habits', 'long']);
    // A level 2 holds its level 3; the heading inside the code block is text.
    expect(sections[0]!.text).toContain('### A sub-part');
    expect(sections[0]!.text).toContain('## Not a heading');
    expect(sections[1]!.text).not.toContain('## Instead of');
    // The summary: the first sentence of prose, without bold, a `.` inside backticks kept.
    expect(sections[0]!.summary).toBe('It says one thing: `a. b` stays whole.');
    expect(sections[1]!.summary).toBe('Its prose, see `pages#layouts` and `demo#first-part`.');
    expect(sections[2]!.summary).toBe('');
    expect(sections[3]!.summary).toHaveLength(140);
    expect(sections[3]!.summary.endsWith('…')).toBe(true);
  });

  it('a section that is the whole text to its end: its first sentence is all of it', () => {
    expect(sectionsOf('## Only\n\nNo full stop at all')[0]).toEqual({ name: 'only', summary: 'No full stop at all', text: '## Only\n\nNo full stop at all' });
  });

  it('a topic lists its sections; topic#section is that section alone, with what it names', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fudic-guide-'));
    try {
      for (const t of TOPICS) writeFileSync(join(dir, `${t}.md`), `# ${t}\n`);
      writeFileSync(join(dir, 'view.md'), BODY.replace('# demo', '# view').replace('demo#first-part', 'view#first-part'));
      const own = new Guide(`${dir}/`);
      const whole = own.read('view');
      if (!('page' in whole)) throw new Error('expected a page');
      expect(whole.page.sections?.map((s) => s.name)).toEqual(['first-part', 'a-sub-part', 'instead-of-react-habits', 'long']);
      const part = own.read(' View#A-Sub-Part ');
      if (!('page' in part)) throw new Error('expected a page');
      expect(part.page.topic).toBe('view#a-sub-part');
      expect(part.page.body).toBe('# view\n\n### A sub-part\n\n| a table | first |\n\nIts prose, see `pages#layouts` and `view#first-part`.\n');
      expect(part.page.related).toEqual(['pages#layouts', 'view#first-part']);
      expect(part.page.sections).toEqual(whole.page.sections);
      // The section names itself: not related to itself.
      const first = own.read('view#first-part');
      expect('page' in first && first.page.related).toEqual(['pages#layouts']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a section the topic does not have: FUD1403 with the sections there are', () => {
    const result = new Guide().read('workflow#nope');
    if (!('error' in result)) throw new Error('expected an error');
    expect(result.error.code).toBe('FUD1403');
    expect(result.error.message).toContain('workflow#one-step-at-a-time');
  });

  it('reading a section counts as reading its topic', () => {
    const session = new Session();
    session.read('components#events');
    expect(session.has('components')).toBe(true);
  });

  it('every section of the guide has a summary, and names in backticks only sections that exist', () => {
    const guide = new Guide();
    for (const topic of TOPICS) {
      const result = guide.read(topic);
      if (!('page' in result)) throw new Error('expected a page');
      for (const section of result.page.sections ?? []) expect(section.summary, `${topic}#${section.name}`).not.toBe('');
      for (const ref of result.page.related.filter((r) => r.includes('#'))) expect('page' in guide.read(ref), ref).toBe(true);
    }
  });
});
