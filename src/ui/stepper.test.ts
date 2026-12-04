import { describe, expect, it } from 'vitest';
import type { EnvelopeStage } from '../app/prototype-stages';
import { stageCaption } from './stepper';

const N = '\u00a0';
const outline: EnvelopeStage['outline'] = [[[[100.5, 13.7], [100.501, 13.7], [100.501, 13.701]]]];
const none: EnvelopeStage['outline'] = [];

const stage = (rest: Partial<EnvelopeStage> & Pick<EnvelopeStage, 'id'>): EnvelopeStage => ({ label: rest.id, outline, groundAreaM2: 1064, blocks: [], ...rest });

describe('stageCaption', () => {
  // AC-51
  it('AC-51 names the plot area', () => {
    expect(stageCaption(stage({ id: 'plot', groundAreaM2: 2000 }), 'B')).toBe(`Plot: 2,000${N}m²`);
  });

  // AC-52
  it('AC-52 says how much ground the road building line removes', () => {
    expect(stageCaption(stage({ id: 'building-line', removed: { value: 48, unit: 'm2' } }), 'B')).toBe(`Road building line: removes 48${N}m² of buildable ground`);
    expect(stageCaption(stage({ id: 'building-line', removed: { value: 0, unit: 'm2' } }), 'B')).toBe('Road building line: removes no buildable ground');
  });

  // AC-53: the setback figure belongs to the selected design.
  it('AC-53 names the selected design and the ground the setbacks remove', () => {
    const b = stageCaption(stage({ id: 'setbacks', groundAreaM2: 1064, removed: { value: 888, unit: 'm2' } }), 'B');
    expect(b).toBe(`Setbacks (Design B): removes 888${N}m² of buildable ground, from 1,952${N}m² to 1,064${N}m²`);
    const a = stageCaption(stage({ id: 'setbacks', groundAreaM2: 1496, removed: { value: 456, unit: 'm2' } }), 'A');
    expect(a).toContain('Design A');
    expect(a).toContain(`456${N}m²`);
  });

  // AC-54
  it('AC-54 gives the front-face height and the envelope volume', () => {
    expect(stageCaption(stage({ id: 'height-plane', frontHeightM: 36, volumeM3: 51234 }), 'B')).toBe(`Height plane: 36${N}m at the front face, 51,234${N}m³ envelope`);
  });

  // AC-55
  it('AC-55 gives the floor area the cap removes, or says it is not binding', () => {
    expect(stageCaption(stage({ id: 'far-cap', removed: { value: 12000, unit: 'm2' } }), 'B')).toBe(`Floor-area cap: removes 12,000${N}m² of floor area`);
    expect(stageCaption(stage({ id: 'far-cap' }), 'A')).toBe('Floor-area cap: not binding');
  });

  // AC-58
  it('AC-58 says "No buildable area" for the height plane and the cap when nothing is left', () => {
    expect(stageCaption(stage({ id: 'height-plane', outline: none, groundAreaM2: 0 }), 'A')).toBe('No buildable area');
    expect(stageCaption(stage({ id: 'far-cap', outline: none, groundAreaM2: 0 }), 'B')).toBe('No buildable area');
    expect(stageCaption(stage({ id: 'setbacks', outline: none, groundAreaM2: 0 }), 'B')).toContain('no buildable ground');
  });
});
