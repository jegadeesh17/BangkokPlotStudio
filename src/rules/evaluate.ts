// The rules engine entry point: validate, build both regimes' envelopes and designs, and report in longitude/latitude.
import { clipper2Ops } from './geo/clipper2-ops';
import { shapeToMultiPolygon } from './geo/polygon-ops';
import type { LocalPlane } from './geo/local-plane';
import { buildDesign } from './checklist';
import { generateDesignA, generateDesignB } from './designs';
import { REGIME_A, REGIME_B, buildingLineGround, computeEnvelope, governingRoad, mergeSteps } from './envelope';
import type { EnvelopeGeometry, PlanContext, RegimeSpec } from './envelope';
import { buildStages } from './stages';
import type { BuildingLineGround } from './stages';
import { buildRuleLines } from './regulations';
import { preparePlot, prepareRoads } from './validate';
import type { PreparedPlot } from './validate';
import { ZONE_OUTLINE } from './zone';
import type { BuildingType, Envelope, EvaluateInput, EvaluateResult, Issue, MultiPolygon, PlotFacts, RegimeResult } from './types';

const OUTSIDE_ZONE_TOLERANCE_M2 = 0.01;

export function evaluate(input: EvaluateInput): EvaluateResult {
  const checked = preparePlot(input);
  if (!checked.ok) return { status: 'invalid', issues: checked.issues, plotAreaM2: checked.plotAreaM2 };
  const plot = checked.plot;
  const ops = clipper2Ops;
  const plotShape = ops.fromRing(plot.ring);

  const warnings: Issue[] = [];
  const outsideZone = isOutsideZone(plot, plotShape);
  if (outsideZone) {
    warnings.push({
      code: 'outside-zone',
      message: 'Part of this plot is outside zone ย.10-7. Results still assume the ย.10-7 rules.',
    });
  }
  const { roads, warnings: roadWarnings } = prepareRoads(input.roads, plot);
  warnings.push(...roadWarnings);

  const facts: PlotFacts = {
    areaM2: plot.areaM2,
    perimeterM: plot.perimeterM,
    edgeLengthsM: plot.edgeLengthsM,
    outsideZone,
  };
  // The input type is closed, but a value from outside the typed code (a damaged link) must not throw: use the default.
  const buildingType: BuildingType = input.buildingType === 'office' ? 'office' : 'condominium';
  const rules = buildRuleLines(plot.areaM2, roads.map((r) => r.widthM), buildingType);
  if (roads.length === 0) return { status: 'needs-road', plot: facts, rules, warnings };

  const ctx: PlanContext = {
    ops,
    ring: plot.ring,
    plot: plotShape,
    plotAreaM2: plot.areaM2,
    buildingType,
    roads,
    governing: governingRoad(roads),
  };
  const envA = computeEnvelope(ctx, REGIME_A);
  const envB = computeEnvelope(ctx, REGIME_B);
  const lineGround = buildingLineGround(ctx);
  const shared: SharedStageGeometry = {
    plotOutline: shapeToMultiPolygon(plotShape, plot.plane),
    buildingLine: { areaM2: ops.area(lineGround), outline: shapeToMultiPolygon(lineGround, plot.plane) },
  };
  return {
    status: 'ok',
    plot: facts,
    rules,
    warnings,
    regimes: {
      A: regimeResult(ctx, shared, plot.plane, envA, buildDesign(ctx, envA, generateDesignA(ctx, envA), plot.plane)),
      B: regimeResult(ctx, shared, plot.plane, envB, buildDesign(ctx, envB, generateDesignB(ctx, envB), plot.plane)),
    },
  };
}

interface SharedStageGeometry {
  plotOutline: MultiPolygon;
  buildingLine: BuildingLineGround;
}

function regimeResult(
  ctx: PlanContext,
  shared: SharedStageGeometry,
  plane: LocalPlane,
  env: EnvelopeGeometry,
  design: RegimeResult['design'],
): RegimeResult {
  const spec: RegimeSpec = env.spec;
  const setbackOutline = shapeToMultiPolygon(env.inset, plane);
  const blocks = mergeSteps(env.steps).map((b) => ({
    baseM: b.baseM,
    topM: b.topM,
    footprint: shapeToMultiPolygon(b.footprint, plane),
  }));
  const stages = buildStages({ ctx, env, setbackOutline, blocks, ...shared });
  const envelope: Envelope = { regime: spec.id, buildable: env.buildable, setbackOutline, blocks, stages };
  return { envelope, design };
}

function isOutsideZone(plot: PreparedPlot, plotShape: ReturnType<typeof clipper2Ops.fromRing>): boolean {
  const zone = clipper2Ops.fromRing(ZONE_OUTLINE.map((p) => plot.plane.toLocal(p)));
  return clipper2Ops.area(clipper2Ops.difference(plotShape, zone)) > OUTSIDE_ZONE_TOLERANCE_M2;
}
