import { describe, expect, it } from 'vitest';
import { evaluate } from '../rules';
import type { EnvelopeStage, EvaluateResult } from '../rules';
import { FIXTURE_INPUT } from '../rules/fixture';
import { HEIGHT_PLANE_EXPLANATION, STAGE_IDS, STAGE_LABELS, stageCaption } from './stepper';

const N = '\u00a0';
const outline: EnvelopeStage['outline'] = [[[[100.5, 13.7], [100.501, 13.7], [100.501, 13.701]]]];
const none: EnvelopeStage['outline'] = [];

const stage = (rest: Partial<EnvelopeStage> & Pick<EnvelopeStage, 'id'>): EnvelopeStage => ({ label: rest.id, outline, groundAreaM2: 1064, blocks: [], ...rest });

describe('stageCaption', () => {
  // AC-51
  it('AC-51 names the plot area', () => {
    expect(stageCaption(stage({ id: 'plot', groundAreaM2: 2000 }), 'B', 'condominium')).toBe(`Plot: 2,000${N}m²`);
  });

  // AC-52
  it('AC-52 says how much ground the road building line removes', () => {
    expect(stageCaption(stage({ id: 'building-line', removed: { value: 48, unit: 'm2' } }), 'B', 'condominium')).toBe(`Road building line: removes 48${N}m² of buildable ground`);
    expect(stageCaption(stage({ id: 'building-line', removed: { value: 0, unit: 'm2' } }), 'B', 'condominium')).toBe('Road building line: removes no buildable ground');
  });

  // AC-53: the setback figure belongs to the selected design.
  it('AC-53 names the selected design and the ground the setbacks remove', () => {
    const b = stageCaption(stage({ id: 'setbacks', groundAreaM2: 1064, removed: { value: 888, unit: 'm2' } }), 'B', 'condominium');
    expect(b).toBe(`Setbacks (Design B): removes 888${N}m² of buildable ground, from 1,952${N}m² to 1,064${N}m²`);
    const a = stageCaption(stage({ id: 'setbacks', groundAreaM2: 1496, removed: { value: 456, unit: 'm2' } }), 'A', 'condominium');
    expect(a).toContain('Design A');
    expect(a).toContain(`456${N}m²`);
  });

  // AC-54
  it('AC-54 starts the height plane with the plain line, then gives the front-face height and the envelope volume', () => {
    const caption = stageCaption(stage({ id: 'height-plane', frontHeightM: 36, volumeM3: 51234 }), 'B', 'condominium');
    expect(HEIGHT_PLANE_EXPLANATION).toBe('Each point of the building can be at most twice as high as its distance to the far side of the road.');
    expect(caption.startsWith(HEIGHT_PLANE_EXPLANATION)).toBe(true);
    expect(caption).toBe(`${HEIGHT_PLANE_EXPLANATION} Height plane: 36${N}m at the front face, 51,234${N}m³ envelope`);
    expect(caption).not.toContain('capped');
  });

  it('AC-54 tells Design A that the mid-rise limit caps a taller plane, and leaves a lower plane alone', () => {
    const capped = stageCaption(stage({ id: 'height-plane', frontHeightM: 30, volumeM3: 20000 }), 'A', 'condominium');
    expect(capped).toBe(`${HEIGHT_PLANE_EXPLANATION} Height plane: 30${N}m at the front face, capped at 23${N}m (mid-rise), 20,000${N}m³ envelope`);
    const low = stageCaption(stage({ id: 'height-plane', frontHeightM: 18, volumeM3: 9000 }), 'A', 'condominium');
    expect(low).not.toContain('capped');
  });

  // AC-55
  it('AC-55 gives the floor area the cap removes, or says it is not binding', () => {
    const removed = stageCaption(stage({ id: 'far-cap', removed: { value: 9718, unit: 'm2' }, capacityM2: 25718, limitM2: 16000 }), 'B', 'condominium');
    expect(removed).toBe(`Floor-area cap: removes 9,718${N}m² of floor area (the most a condominium may have here is 16,000${N}m²)`);
    expect(stageCaption(stage({ id: 'far-cap', removed: { value: 5000, unit: 'm2' }, limitM2: 5000 }), 'B', 'office')).toContain('an office');
    expect(stageCaption(stage({ id: 'far-cap', capacityM2: 8000, limitM2: 10000 }), 'A', 'condominium')).toBe('Floor-area cap: not binding');
  });

  // AC-102
  it('AC-102 tells Design A that a mid-rise building must stay under the limit, for either building type', () => {
    const cap = stage({ id: 'far-cap', removed: { value: 657, unit: 'm2' }, capacityM2: 10657, limitM2: 10000 });
    const expected = `Floor-area cap: removes 657${N}m² of floor area (a mid-rise building must stay under 10,000${N}m²)`;
    expect(stageCaption(cap, 'A', 'condominium')).toBe(expected);
    expect(stageCaption(cap, 'A', 'office')).toBe(expected);
    expect(stageCaption(cap, 'A', 'condominium')).not.toContain('may have here');
    expect(stageCaption(stage({ id: 'far-cap', removed: { value: 657, unit: 'm2' } }), 'A', 'condominium')).toBe(`Floor-area cap: removes 657${N}m² of floor area`);
  });

  // AC-58
  it('AC-58 says "No buildable area" for the height plane and the cap when nothing is left, and keeps the plain line', () => {
    expect(stageCaption(stage({ id: 'height-plane', outline: none, groundAreaM2: 0 }), 'A', 'condominium')).toBe(`${HEIGHT_PLANE_EXPLANATION} No buildable area`);
    expect(stageCaption(stage({ id: 'far-cap', outline: none, groundAreaM2: 0 }), 'B', 'office')).toBe('No buildable area');
    expect(stageCaption(stage({ id: 'setbacks', outline: none, groundAreaM2: 0 }), 'B', 'condominium')).toContain('no buildable ground');
  });

  it('has five steps in the order of the stepper, each with a label', () => {
    expect(STAGE_IDS.map((id) => STAGE_LABELS[id])).toEqual(['Plot', 'Road building line', 'Setbacks', 'Height plane', 'Floor-area cap']);
  });
});

describe('stageCaption on the engine stages for plot P1 on a 12 m road', () => {
  const result: EvaluateResult = evaluate(FIXTURE_INPUT);
  if (result.status !== 'ok') throw new Error('the fixture plot must evaluate to designs');
  const caption = (regime: 'A' | 'B', id: EnvelopeStage['id']): string => {
    const found = result.regimes[regime].envelope.stages?.find((s) => s.id === id);
    if (!found) throw new Error(`no ${id} stage`);
    return stageCaption(found, regime, 'condominium').replace(/\u00a0/g, ' ');
  };

  it('AC-51 AC-52 AC-53 AC-54 AC-55 gives the figures the specification names', () => {
    expect(caption('B', 'plot')).toBe('Plot: 2,000 m²');
    expect(caption('B', 'building-line')).toBe('Road building line: removes 48 m² of buildable ground');
    expect(caption('B', 'setbacks')).toContain('removes 888 m² of buildable ground, from 1,952 m² to 1,064 m²');
    expect(caption('A', 'setbacks')).toContain('removes 456 m² of buildable ground, from 1,952 m² to 1,496 m²');
    expect(caption('B', 'height-plane')).toContain('36 m at the front face');
    expect(caption('B', 'height-plane').startsWith(HEIGHT_PLANE_EXPLANATION)).toBe(true);
    expect(caption('A', 'height-plane')).toContain('capped at 23 m (mid-rise)');
    expect(caption('A', 'far-cap')).toContain('removes 472 m² of floor area');
    expect(caption('B', 'far-cap')).toContain('removes 9,718 m² of floor area');
  });
});
