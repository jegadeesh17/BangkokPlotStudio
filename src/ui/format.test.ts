import { describe, expect, it } from 'vitest';
import { formatArea, formatLength, formatMetres, formatRequirement, formatThaiArea, formatValue, formatVolume, superscriptUnits } from './format';

describe('number formatting', () => {
  // AC-13: the headline limit for P1 reads 16,000 m².
  it('AC-13 formats areas with a thousands separator and a non-breaking unit', () => {
    expect(formatArea(16000)).toBe('16,000 m²');
    expect(formatArea(1496.4)).toBe('1,496 m²');
  });

  it('formats lengths and values by unit', () => {
    expect(formatLength(40)).toBe('40 m');
    expect(formatValue(1.2, 'm')).toBe('1.2 m');
    expect(formatValue(50, 'percent')).toBe('50%');
    expect(formatValue(2, 'ratio')).toBe('2 : 1');
  });

  it('shows a dash for a value that is not known yet', () => {
    expect(formatValue(null, 'm')).toBe('–');
  });

  // A value that rounds to nothing must read 0, never "-0".
  it('never prints a negative zero', () => {
    expect(formatMetres(-0)).toBe('0 m');
    expect(formatMetres(-0.004)).toBe('0 m');
    expect(formatLength(-0.01)).toBe('0 m');
    expect(formatArea(-0.4)).toBe('0 m²');
    expect(formatValue(-0, 'm')).toBe('0 m');
    expect(formatValue(-0.001, 'percent')).toBe('0%');
    expect(formatValue(-0.001, 'ratio')).toBe('0 : 1');
    // A real negative number keeps its sign.
    expect(formatMetres(-1.5)).toBe('-1.5 m');
  });

  it('words each comparator', () => {
    expect(formatRequirement('<', 23, 'm')).toBe('under 23 m');
    expect(formatRequirement('<=', 16000, 'm2')).toBe('at most 16,000 m²');
    expect(formatRequirement('>=', 320, 'm2')).toBe('at least 320 m²');
  });

  it('turns the engine’s "m2" into m² without touching other words', () => {
    expect(superscriptUnits('Floor area under 10,000 m2 on a 3 m2x plot, m2')).toBe('Floor area under 10,000 m² on a 3 m2x plot, m²');
  });

  it('keeps a number and its unit together with a non-breaking space, so "10 m" never wraps', () => {
    const NB = ' ';
    expect(superscriptUnits('The road is 7 m wide; a tower needs at least 10 m.')).toBe(`The road is 7${NB}m wide; a tower needs at least 10${NB}m.`);
    expect(superscriptUnits('Under 10,000 m2')).toBe(`Under 10,000${NB}m²`);
    expect(superscriptUnits('about 2 m² of 4 m³')).toBe(`about 2${NB}m² of 4${NB}m³`);
  });

  it('leaves words that only start with m, and text with no number before the unit, as they are', () => {
    expect(superscriptUnits('7 months and 3 minutes, in m')).toBe('7 months and 3 minutes, in m');
    expect(superscriptUnits('Design B 10 times')).toBe('Design B 10 times');
  });
});

describe('Thai land units', () => {
  // AC-66: plot P1 reads 1 rai 1 ngan 0 sq wah.
  it('AC-66 shows 2,000 m² as 1 rai 1 ngan 0 sq wah', () => {
    expect(formatThaiArea(2000)).toBe('1 rai 1 ngan 0 sq wah');
  });

  // AC-67
  it('AC-67 shows 1,000 m² as 0 rai 2 ngan 50 sq wah', () => {
    expect(formatThaiArea(1000)).toBe('0 rai 2 ngan 50 sq wah');
  });

  // AC-68: round to whole square wah first, so the split never shows 100 sq wah or 4 ngan.
  it('AC-68 rounds to whole square wah before splitting', () => {
    expect(formatThaiArea(1999.6)).toBe('1 rai 1 ngan 0 sq wah');
    expect(formatThaiArea(1599.9)).toBe('1 rai 0 ngan 0 sq wah');
    expect(formatThaiArea(399.9)).toBe('0 rai 1 ngan 0 sq wah');
  });

  it('splits a larger plot into rai, ngan and square wah', () => {
    // 3,700 m² = 925 sq wah = 2 rai (800) + 1 ngan (100) + 25 sq wah.
    expect(formatThaiArea(3700)).toBe('2 rai 1 ngan 25 sq wah');
    expect(formatThaiArea(4)).toBe('0 rai 0 ngan 1 sq wah');
  });

  it('reads zero for an area that is zero, negative or not a number', () => {
    expect(formatThaiArea(0)).toBe('0 rai 0 ngan 0 sq wah');
    expect(formatThaiArea(-5)).toBe('0 rai 0 ngan 0 sq wah');
    expect(formatThaiArea(Number.NaN)).toBe('0 rai 0 ngan 0 sq wah');
  });
});

describe('volume formatting', () => {
  it('formats cubic metres with a thousands separator', () => {
    expect(formatVolume(51234.4)).toBe('51,234 m³');
  });
});
