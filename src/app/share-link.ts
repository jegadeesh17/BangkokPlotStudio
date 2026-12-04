// A shareable link keeps the plot, road edges, road widths and building type in the page address after "#", so nothing is
// stored and the fragment never reaches a server (docs/DECISIONS.md, ADR-0025). The format is versioned:
//   #v=1&t=office&p=<base64url of little-endian 64-bit floats lng0,lat0,lng1,lat1,...>&r=0:12,3:8
// Coordinates travel as raw 64-bit floats so a link restores the plot exactly and the results do not move.
import { parseRoadWidth } from '../rules';
import type { BuildingType, EvaluateInput, EvaluateResult, LngLat, Ring } from '../rules';
import { MAX_ROADS, MAX_VERTICES } from '../editor/editor-reducer';
import type { Store } from './store';

export interface SharedState {
  vertices: Ring;
  /** Edge i runs vertex i to vertex (i + 1) % n. A null width is a road edge that has no width yet. */
  roads: readonly { edgeIndex: number; widthM: number | null }[];
  buildingType: BuildingType;
}

/** Where the link lives. `read` returns the whole current address; `replace` sets the fragment ('' removes it) without adding a history entry. */
export interface AddressBar {
  read(): string;
  replace(hash: string): void;
}

export const LINK_FAILED_MESSAGE = 'This link could not be opened. Draw a plot to start.';
/** The same message when a plot stays on screen, where "Draw a plot to start." would be wrong. */
export const LINK_FAILED_WITH_PLOT_MESSAGE = 'This link could not be opened.';

/** The message for a link that could not be opened, given whether a plot (drawn or closed) is still on screen. */
export function linkFailedMessage(plotOnScreen: boolean): string {
  return plotOnScreen ? LINK_FAILED_WITH_PLOT_MESSAGE : LINK_FAILED_MESSAGE;
}

const VERSION = '1';
const MIN_VERTICES = 3;
const BUILDING_TYPES: readonly BuildingType[] = ['condominium', 'office'];
const BASE64URL = /^[A-Za-z0-9_-]*$/;
const EDGE_TEXT = /^\d+$/;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Null when the text is not URL-safe base64 of a whole number of bytes. */
function fromBase64Url(text: string): Uint8Array | null {
  if (!BASE64URL.test(text) || text.length % 4 === 1) return null;
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** A width as the text the road-width box accepts: plain decimals, never exponent form. */
function widthText(widthM: number): string {
  const text = String(widthM);
  return /e/i.test(text) ? widthM.toFixed(20).replace(/0+$/, '') : text;
}

export function encodeShareHash(state: SharedState): string {
  const bytes = new Uint8Array(state.vertices.length * 16);
  const view = new DataView(bytes.buffer);
  state.vertices.forEach(([lng, lat], i) => {
    view.setFloat64(i * 16, lng, true);
    view.setFloat64(i * 16 + 8, lat, true);
  });
  const roads = state.roads.map((r) => `${r.edgeIndex}:${r.widthM === null ? '' : widthText(r.widthM)}`).join(',');
  return `#v=${VERSION}&t=${state.buildingType}&p=${toBase64Url(bytes)}&r=${roads}`;
}

function decodeVertices(text: string): LngLat[] | null {
  const bytes = fromBase64Url(text);
  if (!bytes || bytes.length % 16 !== 0) return null;
  const count = bytes.length / 16;
  if (count < MIN_VERTICES || count > MAX_VERTICES) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const vertices: LngLat[] = [];
  for (let i = 0; i < count; i++) {
    const lng = view.getFloat64(i * 16, true);
    const lat = view.getFloat64(i * 16 + 8, true);
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) return null;
    vertices.push([lng, lat]);
  }
  return vertices;
}

function decodeRoads(text: string, vertexCount: number): SharedState['roads'] | null {
  if (text === '') return [];
  const entries = text.split(',');
  if (entries.length > MAX_ROADS) return null;
  const roads: { edgeIndex: number; widthM: number | null }[] = [];
  for (const entry of entries) {
    const parts = entry.split(':');
    if (parts.length !== 2 || !EDGE_TEXT.test(parts[0])) return null;
    const edgeIndex = Number(parts[0]);
    if (!Number.isSafeInteger(edgeIndex) || edgeIndex >= vertexCount || roads.some((r) => r.edgeIndex === edgeIndex)) return null;
    if (parts[1] === '') {
      roads.push({ edgeIndex, widthM: null });
      continue;
    }
    const width = parseRoadWidth(parts[1]);
    if (!width.ok) return null;
    roads.push({ edgeIndex, widthM: width.widthM });
  }
  return roads;
}

/**
 * Reads a link. Never throws: anything that is not a complete, valid version-1 link gives `{ ok: false }`.
 * `check` is the rules engine's own validation, so crossing edges, tiny plots and oversized plots are not re-implemented here.
 */
export function decodeShareHash(hash: string, check: (input: EvaluateInput) => EvaluateResult): { ok: true; state: SharedState } | { ok: false } {
  const failed = { ok: false } as const;
  try {
    const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
    if (params.get('v') !== VERSION) return failed;
    const buildingType = BUILDING_TYPES.find((type) => type === params.get('t'));
    if (!buildingType) return failed;
    const vertices = decodeVertices(params.get('p') ?? '');
    if (!vertices) return failed;
    const roads = decodeRoads(params.get('r') ?? '', vertices.length);
    if (!roads) return failed;
    // Widths are left out here: the plot alone has to be valid, whatever the roads say.
    if (check({ plot: vertices, roads: [], buildingType }).status === 'invalid') return failed;
    return { ok: true, state: { vertices, roads, buildingType } };
  } catch {
    return failed;
  }
}

/**
 * Keeps the page address in step with the store. A closed plot writes its link (trailing, at most once per `delayMs`, so a
 * vertex drag does not hammer `replaceState`); an open or cleared plot removes the fragment. A refused write is ignored.
 */
export function bindShareLink(options: { store: Store; address: AddressBar; delayMs?: number }): { flush(): string; destroy(): void } {
  const { store, address, delayMs = 300 } = options;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let written: string | null = null;

  function wanted(): string {
    const { editor, buildingType } = store.getState();
    if (!editor.closed) return '';
    return encodeShareHash({ vertices: editor.vertices, roads: editor.roads.map((r) => ({ edgeIndex: r.edgeIndex, widthM: r.widthM })), buildingType });
  }

  function write(hash: string): void {
    try {
      address.replace(hash);
      written = hash;
    } catch (error) {
      // Browsers cap replaceState calls per second and some refuse it outright; the next change tries again.
      console.warn('The page address could not be updated', error);
    }
  }

  const unsubscribe = store.subscribe(() => {
    if (timer !== null || wanted() === written) return;
    timer = setTimeout(() => {
      timer = null;
      const hash = wanted();
      if (hash !== written) write(hash);
    }, delayMs);
  });

  return {
    flush() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      const hash = wanted();
      write(hash);
      // Built from the address without its fragment, so the answer is right even if the write above was refused.
      return address.read().split('#')[0] + hash;
    },
    destroy() {
      unsubscribe();
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
