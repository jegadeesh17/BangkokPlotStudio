// Public types of the rules engine. Results are in longitude/latitude; callers never see the metric plane.

export type LngLat = readonly [lng: number, lat: number];
export type Ring = readonly LngLat[]; // open ring, no repeated closing vertex
export type Polygon = readonly Ring[]; // [outer, ...holes]
export type MultiPolygon = readonly Polygon[];

export interface RoadInput {
  edgeIndex: number;
  widthM: number;
} // edge i runs plot[i] -> plot[(i + 1) % n]
export type BuildingType = 'condominium' | 'office';
export interface EvaluateInput {
  plot: Ring;
  roads: readonly RoadInput[];
  buildingType: BuildingType;
}

export type EvaluateResult =
  | { status: 'invalid'; issues: Issue[]; plotAreaM2: number | null }
  | { status: 'needs-road'; plot: PlotFacts; rules: RuleLine[]; warnings: Issue[] }
  | {
      status: 'ok';
      plot: PlotFacts;
      rules: RuleLine[];
      warnings: Issue[];
      regimes: { A: RegimeResult; B: RegimeResult };
    };

export type IssueCode =
  | 'too-few-vertices'
  | 'too-many-vertices'
  | 'edges-cross'
  | 'too-small'
  | 'too-large'
  | 'bad-road-edge'
  | 'bad-road-width'
  | 'outside-zone';
export interface Issue {
  code: IssueCode;
  message: string;
}
export interface PlotFacts {
  areaM2: number;
  perimeterM: number;
  edgeLengthsM: number[];
  outsideZone: boolean;
}

export type Unit = 'm' | 'm2' | 'ratio' | 'percent';
export interface SourceRef {
  document: string;
  clause: string;
}
export type RuleId =
  | 'far'
  | 'open-space'
  | 'open-space-definition'
  | 'permeable'
  | 'building-line'
  | 'height-plane'
  | 'mid-rise'
  | 'tower'
  | 'tower-access'
  | 'office-floor-area'; // office only
export interface RuleLine {
  id: RuleId;
  label: string;
  limit: string;
  valueForPlot: number | null;
  unit: Unit;
  source: SourceRef;
}

export interface RegimeResult {
  envelope: Envelope;
  design: Design;
}
export interface Envelope {
  regime: 'A' | 'B';
  buildable: boolean;
  setbackOutline: MultiPolygon;
  blocks: EnvelopeBlock[];
  /** When present, the five stages in order; the last stage's blocks equal `blocks`. */
  stages?: EnvelopeStage[];
}
export interface EnvelopeBlock {
  baseM: number;
  topM: number;
  footprint: MultiPolygon;
} // equal steps merged

export type EnvelopeStageId = 'plot' | 'building-line' | 'setbacks' | 'height-plane' | 'far-cap';
export interface EnvelopeStage {
  id: EnvelopeStageId;
  /** "Plot" | "Road building line" | "Setbacks" | "Height plane" | "Floor-area cap". */
  label: string;
  /** Buildable ground after the rules so far; the plot itself at 'plot'; empty when none is left. */
  outline: MultiPolygon;
  /** Area of `outline`, in m2. */
  groundAreaM2: number;
  /** The 3D volume after the rules so far; empty at 'plot'. */
  blocks: EnvelopeBlock[];
  /**
   * 'building-line' and 'setbacks': ground removed, in m2. 'far-cap': floor area removed, in m2, absent when the cap
   * does not bind. Absent on 'plot' and 'height-plane'.
   */
  removed?: { value: number; unit: Unit };
  /** 'height-plane' only: the envelope's volume in m3. */
  volumeM3?: number;
  /** 'height-plane' only: the height-plane limit at the envelope face nearest the governing road, in metres. */
  frontHeightM?: number;
  /** 'far-cap' only: the floor area the envelope holds in 3.0 m floors, in m2. */
  capacityM2?: number;
  /** 'far-cap' only: the design's maximum allowed floor area, in m2. */
  limitM2?: number;
}
export interface Floor {
  level: number;
  baseM: number;
  topM: number;
  areaM2: number;
  footprint: MultiPolygon;
}
export interface Design {
  id: 'A' | 'B';
  name: string;
  floors: Floor[];
  totalFloorAreaM2: number; // integer, exactly the sum of floors[].areaM2
  footprintAreaM2: number;
  heightM: number;
  openSpaceM2: number;
  permeableM2: number;
  checklist: CheckLine[];
  pass: boolean;
  notes: string[]; // e.g. "road width capped floor area at 30,000 m²"
  /** The plot minus the ground-floor footprint (the ground left uncovered); absent when the design has no floors. */
  openSpaceGround?: MultiPolygon;
  /** Set when there is buildable area after the setbacks but no floor of at least 400 m² fits (the design has no floors). */
  tooSmallForMinFloor?: boolean;
}
export interface CheckLine {
  ruleId: RuleId | 'buildable-area' | 'setbacks';
  label: string;
  required: { comparator: '<' | '<=' | '>='; value: number; unit: Unit };
  achieved: { value: number; unit: Unit };
  pass: boolean;
  reason?: string;
}
