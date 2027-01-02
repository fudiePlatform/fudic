/** Two bodies that walk the same tree, written as one (`CodeWriter.mergedWith`). */

import { describe, expect, it } from 'vitest';
import { CodeWriter } from '../../src/emit/writer.js';

const lines = (...text: readonly string[]): CodeWriter => text.reduce((w, line) => w.line(line), new CodeWriter());
const merged = (a: CodeWriter, b: CodeWriter): string | null => a.mergedWith(b, '$new')?.writer.toString() ?? null;

describe('two paths as one', () => {
  it('what they share is written once, and nothing asks which one it is', () => {
    const both = lines('a();', 'b();').mergedWith(lines('a();', 'b();'), '$new')!;
    expect(both.split).toBe(false);
    expect(both.writer.toString()).toBe('a();\nb();');
  });

  it('what only one has goes behind the flag, in its place', () => {
    expect(merged(lines('a();', 'made();', 'z();'), lines('a();', 'z();'))).toBe('a();\nif ($new) {\n  made();\n}\nz();');
    expect(merged(lines('a();', 'z();'), lines('a();', 'found();', 'z();'))).toBe('a();\nif (!$new) {\n  found();\n}\nz();');
    expect(merged(lines('a();', 'made();'), lines('a();', 'found();'))).toBe('a();\nif ($new) {\n  made();\n} else {\n  found();\n}');
  });

  it('an anchor to the source is no difference between two lines', () => {
    const mapped = new CodeWriter().mappedLine({ text: '', src: 7 }, 'a();');
    const both = mapped.mergedWith(lines('a();'), '$new')!;
    expect(both.split).toBe(false);
    expect(both.writer.mappings()).toEqual([{ generatedOffset: 0, sourceOffset: 7 }]);
  });

  it.each([
    ['opens a brace it does not close', ['if (x) {', 'a();', '}'], ['a();']],
    ['closes one it did not open', ['a();', '}', 'b();'], ['a();', 'b();']],
    ['declares a name for the lines after it', ['let x = 1;', 'a();'], ['a();']],
    ['is on the other side', ['a();'], ['const x = 1;', 'a();']],
  ])('gives up when a line that differs %s', (_, a, b) => {
    expect(merged(lines(...a), lines(...b))).toBeNull();
  });

  it('a brace inside a string opens nothing', () => {
    expect(merged(lines('say("{");'), lines())).toBe('if ($new) {\n  say("{");\n}');
  });
});
