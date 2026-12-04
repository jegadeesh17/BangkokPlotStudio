import { describe, expect, it } from 'vitest';
import { formatArea, formatLength, formatMetres, formatRequirement, formatValue, superscriptUnits } from './format';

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
    expect(superscriptUnits('Floor area under 10,000 m2 on a 3 m2x plot, m2')).toBe('Floor area under 10,000 m² on a 3 m2x plot, m²');
  });
});
