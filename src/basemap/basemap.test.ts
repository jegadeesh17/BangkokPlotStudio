import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BasemapStatus } from './basemap';

// basemap.ts imports MapLibre, which needs a browser; only the status logic is under test here.
vi.mock('maplibre-gl', () => ({ Map: class {}, NavigationControl: class {} }));

const { createStatusMachine } = await import('./basemap');

type Listener = (event?: { error?: unknown; sourceId?: string }) => void;

// An event emitter shaped like the part of a MapLibre map that the status logic listens to.
function fakeMap() {
  const listeners = new Map<string, Listener[]>();
  return {
    on(type: string, listener: Listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    },
    emit(type: string, event?: { error?: unknown; sourceId?: string }) {
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
  };
}

function setup() {
  const map = fakeMap();
  const machine = createStatusMachine(map as unknown as Parameters<typeof createStatusMachine>[0]);
  const seen: BasemapStatus[] = [];
  machine.onStatus((status) => seen.push(status));
  return { map, machine, seen };
}

const tileError = () => ({ error: new Error('Failed to fetch tile'), sourceId: 'openmaptiles' });

describe('basemap status', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  afterEach(() => warn.mockClear());

  it('starts loading and becomes ready on the first idle', () => {
    const { map, machine, seen } = setup();
    expect(machine.status()).toBe('loading');
    map.emit('idle');
    expect(machine.status()).toBe('ready');
    expect(seen).toEqual(['ready']);
  });

  // AC-87
  it('AC-87 keeps ready, and logs a warning, when a tile fails after the first idle', () => {
    const { map, machine, seen } = setup();
    map.emit('idle');
    map.emit('error', tileError());
    expect(machine.status()).toBe('ready');
    expect(seen).toEqual(['ready']);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('AC-87 keeps ready through repeated tile failures and later idles', () => {
    const { map, machine } = setup();
    map.emit('idle');
    map.emit('error', tileError());
    map.emit('error', tileError());
    map.emit('idle');
    expect(machine.status()).toBe('ready');
  });

  // AC-87: the full-screen error is for a style failure or a failed first load.
  it('AC-87 gives error for a style failure after the first idle', () => {
    const { map, machine } = setup();
    map.emit('idle');
    map.emit('error', { error: new Error('Style could not be loaded') });
    expect(machine.status()).toBe('error');
  });

  it('AC-87 gives error for a failure before the first idle, including a tile failure', () => {
    const early = setup();
    early.map.emit('error', tileError());
    expect(early.machine.status()).toBe('error');

    const style = setup();
    style.map.emit('error', { error: new Error('Style could not be loaded') });
    expect(style.machine.status()).toBe('error');
  });

  it('ignores a request that was cancelled because the camera moved on', () => {
    const { map, machine } = setup();
    const abort = new Error('cancelled');
    abort.name = 'AbortError';
    map.emit('error', { error: abort, sourceId: 'openmaptiles' });
    expect(machine.status()).toBe('loading');
    expect(warn).not.toHaveBeenCalled();
  });

  it('goes back to loading for Retry and to ready on the next idle', () => {
    const { map, machine, seen } = setup();
    map.emit('error', { error: new Error('offline') });
    machine.markLoading();
    expect(machine.status()).toBe('loading');
    map.emit('idle');
    expect(seen).toEqual(['error', 'loading', 'ready']);
  });

  it('stops calling a listener after it unsubscribes', () => {
    const { map, machine } = setup();
    const extra: BasemapStatus[] = [];
    const off = machine.onStatus((status) => extra.push(status));
    off();
    map.emit('idle');
    expect(extra).toEqual([]);
  });
});
