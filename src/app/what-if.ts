// "What would a wider road or the other building type allow?" The rules engine is run again on the current input with one
// thing changed, once the input has stopped changing. Nothing here knows the rules: the answers are the engine's own, so a
// line that says what a change would give is what the tool then shows after the user makes that change.
import type { BuildingType, EvaluateInput, EvaluateResult, RoadInput } from '../rules';

/** The two road widths at which a rule changes: the tower's road access and the office floor-area condition. */
const ROAD_WIDTHS_M = [10, 12] as const;

export type WhatIfVariant =
  | { kind: 'road'; widthM: 10 | 12; input: EvaluateInput }
  | { kind: 'type'; input: EvaluateInput };

export interface WhatIfSet {
  /** The fingerprint of the input the variants were made from: the same text the frame scheduler keys its cache on. */
  key: string;
  /** Only the variants that ran without an engine error. */
  results: { variant: WhatIfVariant; result: EvaluateResult }[];
}

/** The index of the road that governs: the widest, and the first in the list when widths are equal (the engine's choice). */
function widestRoadIndex(roads: readonly RoadInput[]): number {
  let widest = -1;
  roads.forEach((road, index) => {
    if (widest === -1 || road.widthM > roads[widest]!.widthM) widest = index;
  });
  return widest;
}

const OTHER_TYPE: Record<BuildingType, BuildingType> = { condominium: 'office', office: 'condominium' };

/**
 * The inputs to try: the widest road at 10 m and at 12 m when that is wider than it now (only that road changes), then the
 * other building type with everything else the same. A road variant is built even when no line will be shown for it,
 * because the "would pass at 10 m" line needs the 10 m result.
 */
export function whatIfVariants(input: EvaluateInput): WhatIfVariant[] {
  const variants: WhatIfVariant[] = [];
  const widest = widestRoadIndex(input.roads);
  if (widest !== -1) {
    for (const widthM of ROAD_WIDTHS_M) {
      if (widthM <= input.roads[widest]!.widthM) continue;
      const roads = input.roads.map((road, index) => (index === widest ? { ...road, widthM } : road));
      variants.push({ kind: 'road', widthM, input: { ...input, roads } });
    }
  }
  variants.push({ kind: 'type', input: { ...input, buildingType: OTHER_TYPE[input.buildingType] } });
  return variants;
}

export interface WhatIfRunnerOptions {
  /** The seam to the rules engine; the app passes the real one. */
  evaluate: (input: EvaluateInput) => EvaluateResult;
  /** Gets the set for the latest input, or null when there is nothing to show. */
  onResult: (set: WhatIfSet | null) => void;
  /** How long the input must stay unchanged before any variant runs. */
  delayMs?: number;
}

export interface WhatIfRunner {
  /** Tell the runner the engine input now in force; null when there is no result to compare against. */
  update(input: EvaluateInput | null): void;
}

/** Inputs whose variant results are kept, so going back to an earlier input costs nothing. */
const CACHE_SIZE = 32;

function variantId(variant: WhatIfVariant): string {
  return variant.kind === 'road' ? `road-${variant.widthM}` : 'type';
}

export function createWhatIfRunner(options: WhatIfRunnerOptions): WhatIfRunner {
  const { evaluate, onResult, delayMs = 300 } = options;
  // Per input: each variant's result, or null when the engine threw on it. A Map keeps insertion order, so the first key is the oldest.
  const cache = new Map<string, Map<string, EvaluateResult | null>>();
  let latestKey: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stop = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const deliver = (key: string, variants: WhatIfVariant[], done: Map<string, EvaluateResult | null>): void => {
    if (key !== latestKey) return;
    const results = variants.flatMap((variant) => {
      const result = done.get(variantId(variant));
      return result ? [{ variant, result }] : [];
    });
    onResult({ key, results });
  };

  const remember = (key: string): Map<string, EvaluateResult | null> => {
    let done = cache.get(key);
    if (!done) {
      done = new Map();
      cache.set(key, done);
      if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
    }
    return done;
  };

  // One variant per task, so typing and dragging are never blocked behind three engine calls.
  const runFrom = (key: string, variants: WhatIfVariant[], done: Map<string, EvaluateResult | null>): void => {
    if (key !== latestKey) return;
    const next = variants.find((variant) => !done.has(variantId(variant)));
    if (!next) {
      deliver(key, variants, done);
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      if (key !== latestKey) return;
      try {
        done.set(variantId(next), evaluate(next.input));
      } catch (cause) {
        // This line is left out; the main results and the other lines are unaffected.
        console.error('A what-if computation failed', cause);
        done.set(variantId(next), null);
      }
      runFrom(key, variants, done);
    }, 0);
  };

  return {
    update(input) {
      if (input === null) {
        stop();
        if (latestKey !== null) {
          latestKey = null;
          onResult(null);
        }
        return;
      }
      const key = JSON.stringify(input);
      if (key === latestKey) return;
      latestKey = key;
      stop();
      const variants = whatIfVariants(input);
      const done = remember(key);
      if (variants.every((variant) => done.has(variantId(variant)))) {
        deliver(key, variants, done);
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        runFrom(key, variants, done);
      }, delayMs);
    },
  };
}
