import { describe, expect, it } from 'vitest';
import type { CheckLine, Design } from '../rules';
import { designVerdict, tooSmallMessage } from './verdict';

const line = (over: Partial<CheckLine>): CheckLine => ({
  ruleId: 'far',
  label: 'Floor area',
  required: { comparator: '<=', value: 16000, unit: 'm2' },
  achieved: { value: 12000, unit: 'm2' },
  pass: true,
  ...over,
});

const design = (over: Partial<Design>): Design => ({
  id: 'B',
  name: 'Design B',
  floors: [],
  totalFloorAreaM2: 0,
  footprintAreaM2: 0,
  heightM: 0,
  openSpaceM2: 0,
  permeableM2: 0,
  checklist: [line({})],
  pass: true,
  notes: [],
  ...over,
});

describe('design verdict', () => {
  // The design's full name carries a description ("Design B: slim tower"); the sentence uses the short label.
  it('uses the short label, not the full design name', () => {
    expect(designVerdict(design({ name: 'Design B: slim tower' }), true, 'condominium').text).toBe('Design B passes every check');
  });

  it('says a passing design passes every check', () => {
    expect(designVerdict(design({}), true, 'condominium')).toEqual({ pass: true, text: 'Design B passes every check' });
  });

  // The verdict comes from the failing checklist line's own reason.
  it('names the first failing line and lowers the first letter of its reason', () => {
    const failing = line({
      ruleId: 'tower-access',
      label: 'Tower access',
      pass: false,
      reason: 'The road is 8 m wide; a tower needs at least 10 m.',
    });
    expect(designVerdict(design({ pass: false, checklist: [line({}), failing] }), true, 'condominium')).toEqual({
      pass: false,
      text: 'Design B fails: the road is 8 m wide; a tower needs at least 10 m',
    });
  });

  // The engine writes one decimal ("6.0 m"); a developer reads "6 m".
  it('drops a trailing .0 from the numbers in the reason', () => {
    const line6 = line({ ruleId: 'tower-access', pass: false, reason: 'The road is 6.0 m wide; a tower needs at least 10 m.' });
    expect(designVerdict(design({ pass: false, checklist: [line6] }), true, 'condominium').text).toBe('Design B fails: the road is 6 m wide; a tower needs at least 10 m');
    const line65 = line({ pass: false, reason: 'The road is 6.5 m wide.' });
    expect(designVerdict(design({ pass: false, checklist: [line65] }), true, 'condominium').text).toBe('Design B fails: the road is 6.5 m wide');
  });

  it('counts the other failing lines', () => {
    const bad = (reason: string) => line({ pass: false, reason });
    expect(designVerdict(design({ pass: false, checklist: [bad('Height is 120 m.'), bad('A.'), bad('B.')] }), true, 'condominium').text).toBe(
      'Design B fails: height is 120 m (and 2 more checks fail)',
    );
    expect(designVerdict(design({ pass: false, checklist: [bad('Height is 120 m.'), bad('A.')] }), true, 'condominium').text).toBe(
      'Design B fails: height is 120 m (and 1 more check fails)',
    );
  });

  it('falls back to required and achieved values when a failing line has no reason', () => {
    const noReason = line({ pass: false, required: { comparator: '>=', value: 3, unit: 'm' }, achieved: { value: 1.5, unit: 'm' } });
    expect(designVerdict(design({ pass: false, checklist: [noReason] }), true, 'condominium').text).toBe(
      'Design B fails: Floor area: needs at least 3 m, has 1.5 m',
    );
  });

  it('keeps an acronym intact when lowering the reason', () => {
    const acronym = line({ pass: false, reason: 'FAR is exceeded.' });
    expect(designVerdict(design({ pass: false, checklist: [acronym] }), true, 'condominium').text).toBe('Design B fails: FAR is exceeded');
  });

  it('says there is no buildable area when the setbacks leave nothing', () => {
    expect(designVerdict(design({ pass: false }), false, 'condominium')).toEqual({ pass: false, text: 'Design B: No buildable area after the setbacks' });
  });

  // AC-48: the minimum-floor message names the building type the user chose.
  it('AC-48 says too small for a condo or an office floor by type, with the minimum from the checklist', () => {
    const small = design({
      pass: false,
      tooSmallForMinFloor: true,
      checklist: [line({ ruleId: 'buildable-area', pass: false, required: { comparator: '>=', value: 400, unit: 'm2' } })],
    });
    expect(tooSmallMessage(small, 'condominium')).toBe('Too small for a condo floor (400 m² minimum)');
    expect(tooSmallMessage(small, 'office')).toBe('Too small for an office floor (400 m² minimum)');
    expect(designVerdict(small, true, 'condominium')).toEqual({ pass: false, text: 'Design B: Too small for a condo floor (400 m² minimum)' });
    expect(designVerdict(small, true, 'office')).toEqual({ pass: false, text: 'Design B: Too small for an office floor (400 m² minimum)' });
  });

  // AC-48 negative case: a design that is not too small never names a floor, whatever the type.
  it('AC-48 does not mention a condo or an office floor for a design that is big enough', () => {
    expect(designVerdict(design({}), true, 'office').text).toBe('Design B passes every check');
  });

  // Invalid input: a design marked failed with no failing line still gets a sentence, never an empty one.
  it('still explains a failed design whose checklist has no failing line', () => {
    expect(designVerdict(design({ pass: false }), true, 'condominium').text).toBe('Design B fails: it does not meet every rule');
  });
});
