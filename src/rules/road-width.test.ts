import { describe, expect, it } from 'vitest';
import { parseRoadWidth } from './road-width';

describe('parseRoadWidth (AC-10)', () => {
  it('accepts plain decimal numbers of metres', () => {
    expect(parseRoadWidth('12')).toEqual({ ok: true, widthM: 12 });
    expect(parseRoadWidth(' 7.5 ')).toEqual({ ok: true, widthM: 7.5 });
    expect(parseRoadWidth('100')).toEqual({ ok: true, widthM: 100 });
    expect(parseRoadWidth('.5')).toEqual({ ok: true, widthM: 0.5 });
  });

  it('rejects text that is not a number, with a message', () => {
    for (const text of ['', '   ', 'abc', '12 m', '1e2', '0x10', '1,5', 'NaN', 'Infinity', '--3']) {
      const result = parseRoadWidth(text);
      expect(result.ok, text).toBe(false);
      if (!result.ok) expect(result.message.length).toBeGreaterThan(0);
    }
  });

  it('rejects zero and negative widths', () => {
    expect(parseRoadWidth('0').ok).toBe(false);
    expect(parseRoadWidth('-4').ok).toBe(false);
    expect(parseRoadWidth('0.0').ok).toBe(false);
  });

  it('rejects widths above 100 m, accepting exactly 100', () => {
    const result = parseRoadWidth('100.01');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('100');
    expect(parseRoadWidth('250').ok).toBe(false);
  });
});
