// The only entry point other modules may import from src/rules.
export { evaluate } from './evaluate';
export { parseRoadWidth } from './road-width';
export { ZONE_OUTLINE } from './zone';
export type {
  LngLat,
  Ring,
  Polygon,
  MultiPolygon,
  BuildingType,
  RoadInput,
  EvaluateInput,
  EvaluateResult,
  IssueCode,
  Issue,
  PlotFacts,
  Unit,
  SourceRef,
  RuleLine,
  RuleId,
  RegimeResult,
  Envelope,
  EnvelopeBlock,
  EnvelopeStage,
  EnvelopeStageId,
  Floor,
  Design,
  CheckLine,
} from './types';
