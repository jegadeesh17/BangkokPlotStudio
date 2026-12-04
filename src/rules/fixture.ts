// Canned result for plot P1 (40 m x 50 m, one 40 m side on a 12 m road), built from plain rectangles. It stands in for
// `evaluate` while building and testing the UI. The headline numbers match the engine's answer for the same plot; the
// shapes are simplified (rectangular plates, no setback detail beyond the stepped height plane).
import { createPlane } from './geo/local-plane';
import type { XY } from './geo/local-plane';
import { buildRuleLines } from './regulations';
import type {
  CheckLine,
  Design,
  EnvelopeBlock,
  EvaluateInput,
  EvaluateResult,
  Floor,
  LngLat,
  MultiPolygon,
  Ring,
} from './types';

const ORIGIN: LngLat = [100.5635, 13.7295];
const plane = createPlane(ORIGIN);

const P1_METRES: XY[] = [
  { x: -20, y: -25 },
  { x: 20, y: -25 },
  { x: 20, y: 25 },
  { x: -20, y: 25 },
];

/** Plot P1 as a ring; edge 0 (the south side, 40 m long) is the road edge. */
export const FIXTURE_PLOT: Ring = P1_METRES.map((p) => plane.toLngLat(p));
export const FIXTURE_INPUT: EvaluateInput = {
  plot: FIXTURE_PLOT,
  roads: [{ edgeIndex: 0, widthM: 12 }],
  buildingType: 'condominium',
};

const ROAD_WIDTH_M = 12;
const PLOT_AREA_M2 = 2000;

function rect(x0: number, y0: number, x1: number, y1: number): MultiPolygon {
  const corners: XY[] = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return [[corners.map((p) => plane.toLngLat(p))]];
}

// y = -25 is the road edge, so distance from the road d = y + 25.
const yAt = (d: number): number => d - 25;

/** Step k of the height plane: footprint starts at d = max(inner, 1.5 k - w). */
function stepStart(k: number, inner: number): number {
  return Math.max(inner, 1.5 * k - ROAD_WIDTH_M);
}

function blocksFor(inset: number, farD: number, steps: number): EnvelopeBlock[] {
  const blocks: EnvelopeBlock[] = [];
  let k = 1;
  while (k <= steps) {
    const start = stepStart(k, inset);
    if (start >= farD) break;
    let last = k;
    while (last + 1 <= steps && stepStart(last + 1, inset) === start) last++;
    blocks.push({
      baseM: 3 * (k - 1),
      topM: 3 * last,
      footprint: rect(-20 + inset, yAt(start), 20 - inset, yAt(farD)),
    });
    k = last + 1;
  }
  return blocks;
}

function line(partial: Omit<CheckLine, 'pass'> & { pass?: boolean }): CheckLine {
  return { pass: true, ...partial };
}

function checklist(id: 'A' | 'B', total: number, footprint: number, heightM: number): CheckLine[] {
  const open = PLOT_AREA_M2 - footprint;
  const requiredOpen = Math.max(0.3 * PLOT_AREA_M2, 0.04 * total);
  const lines: CheckLine[] = [
    line({ ruleId: 'buildable-area', label: 'Buildable area after setbacks (a floor needs at least 400 m²)', required: { comparator: '>=', value: 400, unit: 'm2' }, achieved: { value: id === 'A' ? 1496 : 1064, unit: 'm2' } }),
    line({ ruleId: 'setbacks', label: 'Setback from plot boundary', required: { comparator: '>=', value: id === 'A' ? 3 : 6, unit: 'm' }, achieved: { value: id === 'A' ? 3 : 6, unit: 'm' } }),
    line({ ruleId: 'building-line', label: 'Road setback (building line or regime setback, the larger)', required: { comparator: '>=', value: id === 'A' ? 3 : 6, unit: 'm' }, achieved: { value: id === 'A' ? 3 : 6, unit: 'm' } }),
    line({ ruleId: 'height-plane', label: 'Margin under the height limit (2 × distance to the far side of the road)', required: { comparator: '>=', value: 0, unit: 'm' }, achieved: { value: 0, unit: 'm' } }),
    id === 'A'
      ? line({ ruleId: 'mid-rise', label: 'Height under 23 m', required: { comparator: '<', value: 23, unit: 'm' }, achieved: { value: heightM, unit: 'm' } })
      : line({ ruleId: 'tower', label: 'Total floor area within the tower limit', required: { comparator: '<=', value: 16000, unit: 'm2' }, achieved: { value: total, unit: 'm2' } }),
  ];
  if (id === 'A') {
    lines.push(line({ ruleId: 'mid-rise', label: 'Total floor area under 10,000 m²', required: { comparator: '<', value: 10000, unit: 'm2' }, achieved: { value: total, unit: 'm2' } }));
  } else {
    lines.push(line({ ruleId: 'tower-access', label: 'Tower road access', required: { comparator: '>=', value: 12, unit: 'm' }, achieved: { value: 40, unit: 'm' } }));
  }
  lines.push(
    line({ ruleId: 'far', label: 'Floor area ratio', required: { comparator: '<=', value: 16000, unit: 'm2' }, achieved: { value: total, unit: 'm2' } }),
    line({ ruleId: 'open-space', label: 'Open space', required: { comparator: '>=', value: requiredOpen, unit: 'm2' }, achieved: { value: open, unit: 'm2' } }),
    line({ ruleId: 'open-space-definition', label: 'Open space counted at ground level only', required: { comparator: '<=', value: 1.2, unit: 'm' }, achieved: { value: 0, unit: 'm' } }),
    line({ ruleId: 'permeable', label: 'Permeable share of open space (assumed allocation)', required: { comparator: '>=', value: 50, unit: 'percent' }, achieved: { value: 50, unit: 'percent' } }),
  );
  return lines;
}

function designA(): Design {
  // 7 floors of a 35 m x 39.98 m plate (1,399.3 m², shown as 1,399 m² per floor), centred in the 34 m x 44 m regime footprint's depth.
  const floors: Floor[] = [];
  for (let k = 1; k <= 7; k++) {
    floors.push({ level: k, baseM: 3 * (k - 1), topM: 3 * k, areaM2: 1399, footprint: rect(-17.5, yAt(5), 17.5, yAt(44.98)) });
  }
  const total = 9793;
  return {
    id: 'A',
    name: 'Design A: wide low slab',
    floors,
    totalFloorAreaM2: total,
    footprintAreaM2: 1399.3,
    heightM: 21,
    openSpaceM2: 600.7,
    permeableM2: 300.35,
    checklist: checklist('A', total, 1399.3, 21),
    pass: true,
    notes: [],
  };
}

function designB(): Design {
  // A 28 m wide plate from d = 6 to 36, stacked under the height plane; the top floor is trimmed so the total is 15,993 m², as the engine reports (floors are shown rounded down).
  const target = 15993;
  const floors: Floor[] = [];
  let total = 0;
  for (let k = 1; total < target; k++) {
    const start = stepStart(k, 6);
    const depth = 36 - start;
    if (depth <= 0) break;
    const wanted = Math.min(Math.round(28 * depth), target - total);
    const trimmedDepth = wanted / 28;
    floors.push({
      level: k,
      baseM: 3 * (k - 1),
      topM: 3 * k,
      areaM2: wanted,
      footprint: rect(-14, yAt(36 - trimmedDepth), 14, yAt(36)),
    });
    total += wanted;
  }
  const footprint = floors[0]?.areaM2 ?? 0;
  return {
    id: 'B',
    name: 'Design B: slim tower',
    floors,
    totalFloorAreaM2: total,
    footprintAreaM2: footprint,
    heightM: 3 * floors.length,
    openSpaceM2: PLOT_AREA_M2 - footprint,
    permeableM2: (PLOT_AREA_M2 - footprint) / 2,
    checklist: checklist('B', total, footprint, 3 * floors.length),
    pass: true,
    notes: [],
  };
}

const designAResult = designA();
const designBResult = designB();

export const FIXTURE_RESULT: EvaluateResult = {
  status: 'ok',
  plot: { areaM2: PLOT_AREA_M2, perimeterM: 180, edgeLengthsM: [40, 50, 40, 50], outsideZone: false },
  rules: buildRuleLines(PLOT_AREA_M2, [ROAD_WIDTH_M], 'condominium'),
  warnings: [],
  regimes: {
    A: {
      envelope: { regime: 'A', buildable: true, setbackOutline: rect(-17, yAt(3), 17, yAt(47)), blocks: blocksFor(3, 47, 7) },
      design: designAResult,
    },
    B: {
      envelope: { regime: 'B', buildable: true, setbackOutline: rect(-14, yAt(6), 14, yAt(44)), blocks: blocksFor(6, 44, 200) },
      design: designBResult,
    },
  },
};

/** The fake of the app-to-rules seam: ignores its input and returns the canned P1 result. */
export function fixtureEvaluate(_input: EvaluateInput): EvaluateResult {
  return FIXTURE_RESULT;
}
