import { describe, expect, it } from 'vitest';
import { drawingHintVisible } from './dom';
import type { MatchMedia } from './dom';

// A stand-in for window.matchMedia: only the listed queries match.
const matching = (...queries: string[]): MatchMedia => (query) => ({ matches: queries.includes(query) });

describe('drawingHintVisible', () => {
  // AC-91
  it('is true only when no pointer at all is reported', () => {
    expect(drawingHintVisible(matching('(any-pointer: none)'))).toBe(true);
  });

  // AC-91
  it('is false when a mouse (fine pointer) is present', () => {
    expect(drawingHintVisible(matching('(any-pointer: fine)'))).toBe(false);
  });

  // AC-91
  it('is false when a touch screen (coarse pointer) is present', () => {
    expect(drawingHintVisible(matching('(any-pointer: coarse)'))).toBe(false);
  });

  // AC-91
  it('asks for the any-pointer: none query and nothing else', () => {
    const asked: string[] = [];
    drawingHintVisible((query) => {
      asked.push(query);
      return { matches: false };
    });
    expect(asked).toEqual(['(any-pointer: none)']);
  });

  // Invalid input: a browser without matchMedia gives no evidence that drawing is impossible.
  it('is false when matchMedia is missing', () => {
    expect(drawingHintVisible(undefined)).toBe(false);
  });
});
