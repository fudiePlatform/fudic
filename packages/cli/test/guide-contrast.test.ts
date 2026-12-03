/**
 * SDD-79 §4.10, criterion 32 — the colours of the guide every new project gets meet WCAG 2.2 AA, in
 * light and in dark. Read from `@fudic/guide`'s `tokens.css` as it ships: each `light-dark(a, b)` gives its
 * two values, and every pair of the table is measured in both modes.
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const TOKENS = readFileSync(createRequire(import.meta.url).resolve('@fudic/guide/tokens.css'), 'utf8');

type Mode = 'light' | 'dark';

/** `--guide-<name>: light-dark(#light, #dark)` of `css`, by name and mode. */
function colours(css: string): ReadonlyMap<string, Readonly<Record<Mode, string>>> {
  const out = new Map<string, Record<Mode, string>>();
  for (const m of css.matchAll(/--guide-([a-z-]+):\s*light-dark\(\s*(#[0-9a-f]{6})\s*,\s*(#[0-9a-f]{6})\s*\)/giu)) {
    out.set(m[1]!, { light: m[2]!, dark: m[3]! });
  }
  return out;
}

/** WCAG 2.2 relative luminance of `#rrggbb`. */
function luminance(hex: string): number {
  const channel = (i: number): number => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The table of §4.10: what is read, on what, and the least it needs. */
const PAIRS: readonly (readonly [readonly string[], readonly string[], number])[] = [
  [['ink', 'muted', 'accent', 'danger'], ['surface', 'raised'], 4.5],
  [['on-accent'], ['accent'], 4.5],
  [['on-danger'], ['danger'], 4.5],
  [['line', 'focus'], ['surface', 'raised'], 3],
];

/** Every pair that falls short in either mode, as `fg/bg mode ratio`. */
function shortfalls(css: string): string[] {
  const c = colours(css);
  const out: string[] = [];
  for (const [fgs, bgs, min] of PAIRS) {
    for (const fg of fgs) {
      for (const bg of bgs) {
        for (const mode of ['light', 'dark'] as const) {
          const r = ratio(c.get(fg)![mode], c.get(bg)![mode]);
          if (r < min) out.push(`${fg}/${bg} ${mode} ${r.toFixed(2)}`);
        }
      }
    }
  }
  return out;
}

describe('the guide\'s colours (criterion 32)', () => {
  it('every colour of the table is a light-dark() pair', () => {
    const c = colours(TOKENS);
    for (const name of ['ink', 'muted', 'surface', 'raised', 'line', 'accent', 'on-accent', 'danger', 'on-danger', 'focus']) {
      expect(c.has(name), name).toBe(true);
    }
  });

  it('meets AA in light and in dark', () => {
    expect(shortfalls(TOKENS)).toEqual([]);
  });

  it('an ink of #999 breaks it', () => {
    const grey = TOKENS.replace(/(--guide-ink:\s*light-dark\()#[0-9a-f]{6}/iu, '$1#999999');
    expect(shortfalls(grey)).toEqual(expect.arrayContaining([expect.stringMatching(/^ink\/surface light /u)]));
  });

  it('measures as WCAG does: black on white is 21, a colour on itself is 1', () => {
    expect(ratio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(ratio('#2457d6', '#2457d6')).toBe(1);
  });
});

describe("the guide's large sizes grow with the width (CLI-42)", () => {
  /** `--guide-text-<size>: clamp(min, base + slope vw, max)`, in rem and vw. */
  const fluid = (size: string): { min: number; base: number; slope: number; max: number } => {
    const m = new RegExp(String.raw`--guide-text-${size}:\s*clamp\(([\d.]+)rem,\s*([\d.]+)rem \+ ([\d.]+)vw,\s*([\d.]+)rem\)`, 'u').exec(TOKENS);
    expect(m, size).not.toBeNull();
    return { min: Number(m![1]), base: Number(m![2]), slope: Number(m![3]), max: Number(m![4]) };
  };
  /** The size, in px, at a viewport `width` px wide. */
  const at = ({ min, base, slope, max }: ReturnType<typeof fluid>, width: number): number =>
    Math.min(max, Math.max(min, base + (slope * width) / 100 / 16)) * 16;

  it.each([
    ['xl', 20, 22],
    ['2xl', 24, 28],
    ['3xl', 32, 40],
  ])('%s: about %ipx on a 360px phone, its full %ipx from 1200px', (size, phone, full) => {
    const f = fluid(size);
    expect(at(f, 360)).toBeCloseTo(phone, 0);
    expect(at(f, 1200)).toBeCloseTo(full, 0);
    expect(at(f, 1920)).toBe(full);
    // With a rem part, so the zoom still grows it; never more than twice its least (WCAG 1.4.4).
    expect(f.base).toBeGreaterThan(0);
    expect(f.max / f.min).toBeLessThanOrEqual(2);
  });

  it('the text one reads stays fixed', () => {
    expect(TOKENS).toMatch(/--guide-text-base:\s*1rem;/u);
  });
});
