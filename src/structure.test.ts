// Import rules for the module boundaries (see docs/ARCHITECTURE.md, "Test commands").
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

interface Source {
  path: string; // relative to src, forward slashes
  text: string;
  imports: string[];
}

const IMPORT = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

const sources: Source[] = sourceFiles(SRC).map((file) => {
  const text = readFileSync(file, 'utf8');
  const imports = [...text.matchAll(IMPORT)].map((m) => m[1] ?? m[2] ?? m[3]);
  return { path: relative(SRC, file).split(sep).join('/'), text, imports };
});

const isTest = (s: Source): boolean => /\.test\.ts$/.test(s.path) || s.path.endsWith('test-helpers.ts');
const inRules = (s: Source): boolean => s.path.startsWith('rules/');

/** Resolve a relative import to a path under src, without extension; null for packages. */
function resolveRelative(from: Source, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const parts = from.path.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

describe('module boundaries', () => {
  it('found the source files it is meant to check', () => {
    expect(sources.some(inRules)).toBe(true);
    expect(sources.some((s) => s.path.startsWith('render/'))).toBe(true);
  });

  it('files under src/rules import nothing from maplibre-gl, deck.gl, render, editor, ui or app', () => {
    const offenders = sources
      .filter(inRules)
      .flatMap((s) => s.imports.map((spec) => ({ s, spec })))
      .filter(({ s, spec }) => {
        if (spec === 'maplibre-gl' || spec.startsWith('maplibre-gl/') || spec.startsWith('@deck.gl/')) return true;
        const target = resolveRelative(s, spec);
        return target !== null && /^(render|editor|ui|app|basemap)(\/|$)/.test(target);
      })
      .map(({ s, spec }) => `${s.path} imports ${spec}`);
    expect(offenders).toEqual([]);
  });

  it('files under src/rules do not touch window or document', () => {
    const offenders = sources
      .filter(inRules)
      .filter((s) => !isTest(s))
      .filter((s) => /(?<![.\w'"])(?:window|document)\s*[.[]|typeof\s+(?:window|document)\b/.test(s.text.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))
      .map((s) => s.path);
    expect(offenders).toEqual([]);
  });

  it('code outside src/rules reaches the engine only through src/rules/index.ts', () => {
    const offenders = sources
      .filter((s) => !inRules(s))
      // Tests may use the canned fixture and test helpers that stand in for the engine.
      .filter((s) => !isTest(s))
      .flatMap((s) => s.imports.map((spec) => ({ s, spec, target: resolveRelative(s, spec) })))
      .filter(({ target }) => target !== null && target.startsWith('rules/') && target !== 'rules/index')
      .map(({ s, spec }) => `${s.path} imports ${spec}`);
    expect(offenders).toEqual([]);
  });

  it('only the renderer implementation imports deck.gl', () => {
    const offenders = sources
      .filter((s) => s.imports.some((spec) => spec.startsWith('@deck.gl/')))
      .map((s) => s.path)
      .filter((path) => path !== 'render/deck-renderer.ts');
    expect(offenders).toEqual([]);
  });
});

// Stand-in code is deleted in the change that lands its replacement (docs/ARCHITECTURE.md, "Stand-in code to delete").
// This list names the stand-ins removed so far; each one that goes appends an entry here.
describe('stand-in code already removed', () => {
  const MARKER = `//${' '}prototype${':'}`;
  const read = (path: string): string => readFileSync(join(SRC, path), 'utf8');

  it('the app takes BuildingType from the engine instead of declaring its own', () => {
    expect(read('app/store.ts')).not.toMatch(/\b(?:type|interface)\s+BuildingType\b/);
    expect(read('app/store.ts')).toMatch(/import type \{[^}]*\bBuildingType\b[^}]*\} from '\.\.\/rules'/);
  });

  it('the engine input carries the selected building type, not a hard-coded one', () => {
    const input = read('app/input.ts');
    expect(input).not.toContain(MARKER);
    expect(input).not.toMatch(/buildingType:\s*'/);
    expect(input).toContain('buildingType: state.buildingType');
  });

  it('the panel and the style sheet no longer carry the office stand-in note', () => {
    for (const path of ['ui/panel.ts', 'style.css']) {
      const text = read(path);
      expect(text, path).not.toContain('Office rules arrive');
      expect(text, path).not.toContain('prototype-note');
    }
  });

  it('the rule stepper reads the engine stages: no stage adapter file, tag or marker is left', () => {
    expect(existsSync(join(SRC, 'app/prototype-stages.ts'))).toBe(false);
    for (const path of ['ui/panel.ts', 'style.css']) expect(read(path), path).not.toContain('prototype-tag');
    for (const path of ['app/scene.ts', 'ui/stepper.ts']) expect(read(path), path).not.toContain(MARKER);
  });

  it('the road-edge suggestion reads the map: no stand-in file or marker is left in the suggestion code', () => {
    for (const path of ['app/prototype-suggestion.ts', 'app/prototype-suggestion.test.ts']) expect(existsSync(join(SRC, path)), path).toBe(false);
    const main = read('main.ts');
    expect(main).not.toContain('watchPlotCloseForPrototype');
    expect(main).toContain('watchPlotClose(store, basemap.roadLines)');
    // main.ts still holds the share-link stand-in, so the marker is checked on the suggestion block only.
    const lines = main.split('\n');
    const call = lines.findIndex((line) => line.startsWith('watchPlotClose(store'));
    expect(call).toBeGreaterThan(0);
    expect(lines.slice(Math.max(0, call - 4), call + 1).join('\n')).not.toContain(MARKER);
    expect(read('ui/panel.ts')).not.toMatch(new RegExp(`${MARKER}[^\\n]*(?:longest edge|suggest)`, 'i'));
  });

  it('the example plots sit on real sites: each is described with the OpenStreetMap way it faces, not as a bare rectangle', () => {
    const text = read('app/examples.ts');
    const blocks = text.split(/\r?\n {2}\{\r?\n/).slice(1);
    expect(blocks).toHaveLength(3);
    for (const block of blocks) {
      const comment = block.split("id: '")[0];
      expect(comment, block.slice(0, 80)).toMatch(/OpenStreetMap way \d{6,}/);
    }
    expect(text).not.toContain('Five corners with the south-east corner cut off');
    expect(text).toContain('exampleSiteProblems');
  });
});
