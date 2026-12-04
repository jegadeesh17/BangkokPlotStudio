import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluate, ZONE_OUTLINE } from '../rules';
import type { LngLat } from '../rules';
import { plotFromMetres, rectangle, TEST_ORIGIN } from '../rules/test-helpers';
import { bindShareLink, decodeShareHash, encodeShareHash, LINK_FAILED_MESSAGE, linkFailedMessage } from './share-link';
import type { AddressBar, SharedState } from './share-link';
import { createStore } from './store';
import type { AppAction } from './store';

const P1 = rectangle(40, 50);
const P1_STATE: SharedState = { vertices: P1, roads: [{ edgeIndex: 0, widthM: 12 }], buildingType: 'office' };

const decode = (hash: string) => decodeShareHash(hash, evaluate);

/** Replaces the parameter `name` in a link, to build a damaged one. */
function withParam(hash: string, name: string, value: string | null): string {
  const params = new URLSearchParams(hash.slice(1));
  if (value === null) params.delete(name);
  else params.set(name, value);
  return `#${params.toString()}`;
}

/** The base64url `p` of a list of numbers written as little-endian 64-bit floats. */
function pointsParam(values: readonly number[]): string {
  const bytes = new Uint8Array(values.length * 8);
  const view = new DataView(bytes.buffer);
  values.forEach((v, i) => view.setFloat64(i * 8, v, true));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('link format', () => {
  it('AC-76 writes version, building type, the plot as base64url and the roads in the documented layout', () => {
    const hash = encodeShareHash({ ...P1_STATE, roads: [{ edgeIndex: 0, widthM: 12 }, { edgeIndex: 3, widthM: 8.5 }] });
    expect(hash).toMatch(/^#v=1&t=office&p=[A-Za-z0-9_-]+&r=0:12,3:8\.5$/);
    expect(hash.length).toBe(`#v=1&t=office&p=&r=0:12,3:8.5`.length + Math.ceil((P1.length * 16 * 4) / 3));
  });

  it('AC-77 a plot, its roads (one without a width) and the building type come back exactly', () => {
    const state: SharedState = { vertices: P1, roads: [{ edgeIndex: 1, widthM: null }, { edgeIndex: 2, widthM: 12.25 }], buildingType: 'condominium' };
    const hash = encodeShareHash(state);
    expect(hash).toContain('r=1:,2:12.25');
    expect(decode(hash)).toEqual({ ok: true, state });
  });

  it('AC-77 the engine gives the same totals for the original and the restored plot', () => {
    const decoded = decode(encodeShareHash(P1_STATE));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const input = (s: SharedState) => ({ plot: s.vertices, roads: s.roads.map((r) => ({ edgeIndex: r.edgeIndex, widthM: r.widthM as number })), buildingType: s.buildingType });
    expect(evaluate(input(decoded.state))).toEqual(evaluate(input(P1_STATE)));
  });

  it('AC-77 a plot without roads round-trips with an empty road list', () => {
    const hash = encodeShareHash({ ...P1_STATE, roads: [] });
    expect(hash.endsWith('&r=')).toBe(true);
    expect(decode(hash)).toEqual({ ok: true, state: { ...P1_STATE, roads: [] } });
    // A link without the r parameter at all also means no roads.
    expect(decode(withParam(hash, 'r', null)).ok).toBe(true);
  });

  it('AC-77 keeps full float precision, including values that are not short decimals', () => {
    const vertices: LngLat[] = [[100.56350000000001, 13.729500000000002], [100.5640123456789, 13.7295], [100.5640123456789, 13.7301987654321]];
    const decoded = decode(encodeShareHash({ vertices, roads: [], buildingType: 'condominium' }));
    expect(decoded.ok && decoded.state.vertices).toEqual(vertices);
  });

  it('AC-79 a 50-vertex plot with two roads is at most 2,000 characters as a full address', () => {
    const ring: LngLat[] = Array.from({ length: 50 }, (_, i) => {
      const angle = (i / 50) * 2 * Math.PI;
      return plotFromMetres(TEST_ORIGIN, [[40 * Math.cos(angle), 40 * Math.sin(angle)]])[0];
    });
    const hash = encodeShareHash({ vertices: ring, roads: [{ edgeIndex: 10, widthM: 100 }, { edgeIndex: 49, widthM: 99.99 }], buildingType: 'condominium' });
    const address = `https://plot-studio.example.com/?test${hash}`;
    expect(address.length).toBeLessThanOrEqual(2000);
    expect(decode(hash)).toEqual({ ok: true, state: { vertices: ring, roads: [{ edgeIndex: 10, widthM: 100 }, { edgeIndex: 49, widthM: 99.99 }], buildingType: 'condominium' } });
  });

  it('writes a width that has an exponent as plain decimals the width box accepts', () => {
    const hash = encodeShareHash({ ...P1_STATE, roads: [{ edgeIndex: 0, widthM: 1e-7 }] });
    expect(hash.split('&r=')[1]).toMatch(/^0:0\.0000001/);
    expect(decode(hash).ok).toBe(true);
  });
});

describe('damaged links', () => {
  const good = encodeShareHash(P1_STATE);
  const bowtie = plotFromMetres(TEST_ORIGIN, [[-20, -25], [20, 25], [20, -25], [-20, 25]]);
  const tiny = plotFromMetres(TEST_ORIGIN, [[0, 0], [8, 0], [8, 8], [0, 8]]);
  const lng = P1[0][0];
  const lat = P1[0][1];

  const cases: [string, string][] = [
    ['an empty fragment', ''],
    ['a bare #', '#'],
    ['text that is not a link', '#hello'],
    ['no version', withParam(good, 'v', null)],
    ['another version', withParam(good, 'v', '2')],
    ['an unknown building type', withParam(good, 't', 'warehouse')],
    ['no building type', withParam(good, 't', null)],
    ['no plot', withParam(good, 'p', null)],
    ['an empty plot', withParam(good, 'p', '')],
    ['base64 with characters outside the alphabet', withParam(good, 'p', 'abc$def!')],
    ['base64 whose length cannot be whole bytes', withParam(good, 'p', 'AAAAA')],
    ['bytes that do not make whole pairs of floats', withParam(good, 'p', pointsParam([lng, lat, lng + 0.001]))],
    ['an odd number of coordinates', withParam(good, 'p', pointsParam([lng, lat, lng + 0.001, lat, lng, lat + 0.001, lng]))],
    ['two vertices', withParam(good, 'p', pointsParam([lng, lat, lng + 0.001, lat]))],
    ['51 vertices', withParam(good, 'p', pointsParam(Array.from({ length: 51 }, (_, i) => [lng + i * 1e-5, lat + (i % 2) * 1e-5]).flat()))],
    ['a longitude above 180', withParam(good, 'p', pointsParam([181, lat, lng, lat, lng, lat + 0.001]))],
    ['a latitude below -90', withParam(good, 'p', pointsParam([lng, -91, lng + 0.001, lat, lng, lat + 0.001]))],
    ['a coordinate that is not a number', withParam(good, 'p', pointsParam([Number.NaN, lat, lng + 0.001, lat, lng, lat + 0.001]))],
    ['an infinite coordinate', withParam(good, 'p', pointsParam([Number.POSITIVE_INFINITY, lat, lng + 0.001, lat, lng, lat + 0.001]))],
    ['edges that cross', encodeShareHash({ ...P1_STATE, vertices: bowtie, roads: [] })],
    ['a plot under 100 m²', encodeShareHash({ ...P1_STATE, vertices: tiny, roads: [] })],
    ['a road edge that is not on the plot', withParam(good, 'r', '4:12')],
    ['a negative road edge', withParam(good, 'r', '-1:12')],
    ['a fractional road edge', withParam(good, 'r', '0.5:12')],
    ['a road edge that is not a number', withParam(good, 'r', 'a:12')],
    ['a repeated road edge', withParam(good, 'r', '0:12,0:8')],
    ['three roads', withParam(good, 'r', '0:12,1:8,2:8')],
    ['a road with no colon', withParam(good, 'r', '0')],
    ['a road width of 0', withParam(good, 'r', '0:0')],
    ['a negative road width', withParam(good, 'r', '0:-5')],
    ['a road width above 100', withParam(good, 'r', '0:100.5')],
    ['a road width that is not a number', withParam(good, 'r', '0:wide')],
    ['an exponent road width', withParam(good, 'r', '0:1e1')],
  ];

  it.each(cases)('AC-80 %s gives { ok: false } and does not throw', (_name, hash) => {
    expect(decode(hash)).toEqual({ ok: false });
  });

  it('AC-80 a check that throws is a damaged link, not an error', () => {
    expect(
      decodeShareHash(good, () => {
        throw new Error('engine failure');
      }),
    ).toEqual({ ok: false });
  });

  it('AC-80 asks the check about the plot alone, with no roads', () => {
    const check = vi.fn(evaluate);
    expect(decodeShareHash(good, check).ok).toBe(true);
    expect(check).toHaveBeenCalledWith({ plot: P1, roads: [], buildingType: 'office' });
  });

  it('AC-80 the fallback message says what happened and what to do', () => {
    expect(LINK_FAILED_MESSAGE).toBe('This link could not be opened. Draw a plot to start.');
  });

  it('AC-80 keeps the "Draw a plot to start." advice for a fresh page and drops it when a plot stays on screen', () => {
    expect(linkFailedMessage(false)).toBe('This link could not be opened. Draw a plot to start.');
    expect(linkFailedMessage(true)).toBe('This link could not be opened.');
  });
});

describe('a plot partly outside the zone', () => {
  it('AC-81 decodes and evaluates with the outside-zone warning', () => {
    // Centred on a corner of the zone outline, so one part of the plot lies inside the zone and the rest outside it.
    const outside = rectangle(40, 50, ZONE_OUTLINE[0]);
    const decoded = decode(encodeShareHash({ vertices: outside, roads: [{ edgeIndex: 0, widthM: 12 }], buildingType: 'condominium' }));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const result = evaluate({ plot: decoded.state.vertices, roads: [{ edgeIndex: 0, widthM: 12 }], buildingType: decoded.state.buildingType });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.warnings.map((w) => w.code)).toContain('outside-zone');
  });
});

describe('binding the link to the page address', () => {
  const BASE = 'https://plot-studio.example.com/app?test';
  let hash: string;
  let replace: ReturnType<typeof vi.fn<(hash: string) => void>>;
  let address: AddressBar;

  beforeEach(() => {
    vi.useFakeTimers();
    hash = '';
    replace = vi.fn((next: string) => {
      hash = next;
    });
    address = { read: () => BASE + hash, replace };
  });
  afterEach(() => vi.useRealTimers());

  const draw: AppAction[] = [...P1.map((point): AppAction => ({ type: 'addVertex', point })), { type: 'closePlot' }];

  it('AC-76 writes nothing for an open plot or hover changes, and writes the link once the plot is closed', () => {
    const store = createStore();
    const binding = bindShareLink({ store, address });
    store.dispatch(draw[0]);
    vi.advanceTimersByTime(300);
    expect(hash).toBe('');
    draw.slice(1).forEach((a) => store.dispatch(a));
    expect(replace).toHaveBeenCalledTimes(1); // the one write made for the open ring (no fragment); the closed plot is not written yet
    vi.advanceTimersByTime(300);
    expect(hash).toBe(encodeShareHash({ vertices: P1, roads: [], buildingType: 'condominium' }));
    binding.destroy();
  });

  it('AC-76 plot, road, width and type changes are each written, at most once per 300 ms and never as a history entry', () => {
    const store = createStore();
    const binding = bindShareLink({ store, address });
    draw.forEach((a) => store.dispatch(a));
    vi.advanceTimersByTime(300);
    replace.mockClear();

    // A burst of changes inside one window is one write, with the latest state.
    store.dispatch({ type: 'toggleRoadEdge', index: 0 });
    store.dispatch({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    store.dispatch({ type: 'setBuildingType', buildingType: 'office' });
    store.dispatch({ type: 'moveVertex', index: 2, point: [P1[2][0] + 0.0001, P1[2][1]] });
    expect(replace).not.toHaveBeenCalled();
    vi.advanceTimersByTime(299);
    expect(replace).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(replace).toHaveBeenCalledTimes(1);
    const decoded = decode(hash);
    expect(decoded.ok && decoded.state.buildingType).toBe('office');
    expect(decoded.ok && decoded.state.roads).toEqual([{ edgeIndex: 0, widthM: 12 }]);
    expect(decoded.ok && decoded.state.vertices[2][0]).toBe(P1[2][0] + 0.0001);

    // Many changes over a long drag write about once per window.
    replace.mockClear();
    for (let i = 1; i <= 20; i++) {
      store.dispatch({ type: 'moveVertex', index: 1, point: [P1[1][0] + i * 1e-6, P1[1][1]] });
      vi.advanceTimersByTime(50);
    }
    vi.advanceTimersByTime(300);
    expect(replace.mock.calls.length).toBeLessThanOrEqual(4);
    expect(replace.mock.calls.length).toBeGreaterThanOrEqual(3);
    binding.destroy();
  });

  it('AC-76 changes that do not touch the link (hover, shown design, step) write nothing', () => {
    const store = createStore();
    const binding = bindShareLink({ store, address });
    draw.forEach((a) => store.dispatch(a));
    vi.advanceTimersByTime(300);
    replace.mockClear();
    store.dispatch({ type: 'hover', target: { kind: 'edge', index: 1 } });
    store.dispatch({ type: 'showDesign', regime: 'B' });
    store.dispatch({ type: 'showStage', stage: 'setbacks' });
    vi.advanceTimersByTime(1000);
    expect(replace).not.toHaveBeenCalled();
    binding.destroy();
  });

  it('AC-76 removes the fragment when the plot is cleared', () => {
    const store = createStore();
    const binding = bindShareLink({ store, address });
    draw.forEach((a) => store.dispatch(a));
    vi.advanceTimersByTime(300);
    expect(hash).not.toBe('');
    store.dispatch({ type: 'clearPlot' });
    vi.advanceTimersByTime(300);
    expect(hash).toBe('');
    expect(replace).toHaveBeenLastCalledWith('');
    binding.destroy();
  });

  it('AC-78 flush writes now and returns the full address with its query kept', () => {
    const store = createStore();
    const binding = bindShareLink({ store, address });
    draw.forEach((a) => store.dispatch(a));
    store.dispatch({ type: 'toggleRoadEdge', index: 0 });
    store.dispatch({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    const full = binding.flush();
    expect(full).toBe(BASE + encodeShareHash({ vertices: P1, roads: [{ edgeIndex: 0, widthM: 12 }], buildingType: 'condominium' }));
    expect(hash).toBe(full.slice(BASE.length));
    // The pending trailing write is cancelled: nothing more is written when its time comes.
    replace.mockClear();
    vi.advanceTimersByTime(1000);
    expect(replace).not.toHaveBeenCalled();
    binding.destroy();
  });

  it('AC-78 flush still returns the right address when the browser refuses the write', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const refusing: AddressBar = {
      read: () => BASE,
      replace: () => {
        throw new DOMException('Too many calls to history.replaceState', 'SecurityError');
      },
    };
    const store = createStore();
    const binding = bindShareLink({ store, address: refusing });
    draw.forEach((a) => store.dispatch(a));
    expect(binding.flush()).toBe(BASE + encodeShareHash({ vertices: P1, roads: [], buildingType: 'condominium' }));
    warn.mockRestore();
    binding.destroy();
  });

  it('AC-76 a refused write is caught and the next change tries again', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let refuse = true;
    const flaky: AddressBar = {
      read: () => BASE + hash,
      replace: (next) => {
        if (refuse) throw new DOMException('refused', 'SecurityError');
        hash = next;
      },
    };
    const store = createStore();
    const binding = bindShareLink({ store, address: flaky });
    draw.forEach((a) => store.dispatch(a));
    expect(() => vi.advanceTimersByTime(300)).not.toThrow();
    expect(hash).toBe('');
    refuse = false;
    store.dispatch({ type: 'setBuildingType', buildingType: 'office' });
    vi.advanceTimersByTime(300);
    expect(decode(hash).ok).toBe(true);
    warn.mockRestore();
    binding.destroy();
  });

  it('flush returns the address without a fragment for an open plot, and destroy stops all writing', () => {
    const store = createStore();
    const binding = bindShareLink({ store, address: { read: () => `${BASE}#v=1&t=office`, replace } });
    store.dispatch({ type: 'addVertex', point: P1[0] });
    expect(binding.flush()).toBe(BASE);
    expect(replace).toHaveBeenLastCalledWith('');
    binding.destroy();
    replace.mockClear();
    store.dispatch({ type: 'addVertex', point: P1[1] });
    vi.advanceTimersByTime(1000);
    expect(replace).not.toHaveBeenCalled();
  });

  it('a custom delay is honoured', () => {
    const store = createStore();
    const binding = bindShareLink({ store, address, delayMs: 1000 });
    draw.forEach((a) => store.dispatch(a));
    vi.advanceTimersByTime(999);
    expect(hash).toBe('');
    vi.advanceTimersByTime(1);
    expect(hash).not.toBe('');
    binding.destroy();
  });
});
