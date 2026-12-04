import { build } from 'vite';
import { describe, expect, it } from 'vitest';

interface BuildItem {
  fileName: string;
  code?: string;
}

// Without an explicit worker URL, the bundled MapLibre looks for its worker next to the bundle and the map stays blank.
// This builds the app in memory and checks that the worker is emitted and that the entry bundle references that file.
describe('production build', () => {
  it('emits the MapLibre worker as an asset and the entry bundle references that file', async () => {
    const result = (await build({ logLevel: 'silent', build: { write: false } })) as { output: BuildItem[] };

    const workerFiles = result.output
      .map((item) => item.fileName)
      .filter((name) => /^assets\/maplibre-gl-worker.*\.mjs$/.test(name));
    expect(workerFiles).toHaveLength(1);

    const entry = result.output.find((item) => /^assets\/index-.*\.js$/.test(item.fileName));
    expect(entry).toBeDefined();
    expect(entry?.code ?? '').toContain(workerFiles[0].slice('assets/'.length));
  }, 120_000);
});
