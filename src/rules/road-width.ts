import { MAX_ROAD_WIDTH_M } from './regulations';

export type RoadWidthResult = { ok: true; widthM: number } | { ok: false; message: string };

const NUMBER_TEXT = /^[+-]?(\d+\.?\d*|\.\d+)$/;

/** Parses the text typed into the road-width box. Accepts a plain decimal number of metres, above 0 and at most 100. */
export function parseRoadWidth(text: string): RoadWidthResult {
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (!NUMBER_TEXT.test(trimmed)) {
    return { ok: false, message: 'Enter the road width as a number of metres, for example 12.' };
  }
  const widthM = Number(trimmed);
  if (!Number.isFinite(widthM) || widthM <= 0) {
    return { ok: false, message: 'Road width must be greater than 0 m.' };
  }
  if (widthM > MAX_ROAD_WIDTH_M) {
    return { ok: false, message: `Road width must be at most ${MAX_ROAD_WIDTH_M} m.` };
  }
  return { ok: true, widthM };
}
