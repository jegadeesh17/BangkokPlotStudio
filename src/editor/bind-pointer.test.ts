import { describe, expect, it } from 'vitest';
import { swallowsClickAfterDrag } from './bind-pointer';

describe('click after a vertex drag', () => {
  it('swallows the click that arrives right after a drag was released on the map', () => {
    expect(swallowsClickAfterDrag(true, 1000, 1002)).toBe(true);
  });

  // The release outside the map sends no click, so the next real click, later on, must still work.
  it('does not swallow a real click that comes long after a drag ended outside the map', () => {
    expect(swallowsClickAfterDrag(true, 1000, 1000 + 2_000)).toBe(false);
  });

  it('does not swallow a click when the vertex was not moved', () => {
    expect(swallowsClickAfterDrag(false, 1000, 1001)).toBe(false);
  });

  // Invalid input: no recorded end time (a drag that has not ended) or a clock that went backwards never swallows.
  it('does not swallow when the drag has no end time or the clock runs backwards', () => {
    expect(swallowsClickAfterDrag(true, null, 1001)).toBe(false);
    expect(swallowsClickAfterDrag(true, 1000, 900)).toBe(false);
  });
});
