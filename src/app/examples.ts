// Example plots inside zone ย.10-7: one tap loads a plot, its road edges and their widths.
// The coordinates are literal (longitude, latitude) so an example never depends on the engine or the map.
import type { Ring } from '../rules';

export interface ExamplePlot {
  id: 'regular' | 'corner' | 'narrow';
  label: string;
  vertices: Ring;
  /** Edge i runs vertices[i] to vertices[(i + 1) % n]. */
  roads: { edgeIndex: number; widthM: number }[];
}

export const EXAMPLES: readonly ExamplePlot[] = [
  {
    // A 40 m by 50 m rectangle (2,000 m²). The 40 m south edge faces a 12 m road.
    id: 'regular',
    label: 'Regular plot',
    vertices: [
      [100.5633151, 13.729274],
      [100.5636849, 13.729274],
      [100.5636849, 13.729726],
      [100.5633151, 13.729726],
    ],
    roads: [{ edgeIndex: 0, widthM: 12 }],
  },
  {
    // Five corners with the south-east corner cut off. The south edge faces a 12 m road and the east edge an 8 m road.
    id: 'corner',
    label: 'Corner plot',
    vertices: [
      [100.5665596, 13.7245921],
      [100.5669109, 13.7245921],
      [100.5670404, 13.7247367],
      [100.5670404, 13.7250079],
      [100.5665596, 13.7250079],
    ],
    roads: [
      { edgeIndex: 0, widthM: 12 },
      { edgeIndex: 2, widthM: 8 },
    ],
  },
  {
    // A 30 m by 48 m rectangle on an 8 m road, too narrow for a tower.
    id: 'narrow',
    label: 'Narrow road',
    vertices: [
      [100.5640613, 13.7259831],
      [100.5643387, 13.7259831],
      [100.5643387, 13.7264169],
      [100.5640613, 13.7264169],
    ],
    roads: [{ edgeIndex: 0, widthM: 8 }],
  },
];

export function findExample(id: string): ExamplePlot | undefined {
  return EXAMPLES.find((example) => example.id === id);
}
