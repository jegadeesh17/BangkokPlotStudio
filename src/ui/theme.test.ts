import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '..', 'style.css'), 'utf8');

const token = (name: string): string => {
  const match = css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
  if (!match) throw new Error(`token ${name} not found in style.css`);
  return match[1];
};

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** The block of declarations of the first rule whose selector is exactly `selector`. */
const rule = (selector: string): string => {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`rule ${selector} not found in style.css`);
  return css.slice(start, css.indexOf('}', start));
};

describe('control borders', () => {
  // WCAG 1.4.11: the boundary of a control needs 3:1 against what it sits on.
  it('reach 3:1 against white and against the paper colour', () => {
    const line = token('--line-strong');
    expect(contrast(line, token('--surface'))).toBeGreaterThanOrEqual(3);
    expect(contrast(line, token('--paper'))).toBeGreaterThanOrEqual(3);
  });

  it('are darker than the hairline used for dividers, which stays decorative', () => {
    expect(luminance(token('--line-strong'))).toBeLessThan(luminance(token('--line')));
  });
});

describe('page containment', () => {
  // Visually hidden text is absolutely positioned; without a positioned panel around it the page grows past the panel.
  it('positions the panel so visually hidden text inside it is clipped by the panel', () => {
    expect(rule('.panel')).toMatch(/position:\s*relative/);
    expect(rule('.panel')).toMatch(/overflow-y:\s*auto/);
  });

  it('does not let the page itself scroll', () => {
    expect(rule('.app')).toMatch(/overflow:\s*hidden/);
  });

  it('keeps the Copy link button wide enough that its label change moves nothing', () => {
    expect(rule('.copy-link')).toMatch(/min-width:\s*[\d.]+rem/);
  });
});
