// Scene colours as deck.gl RGBA. Tuned for legibility over the grey OpenFreeMap buildings.
export type Rgba = [number, number, number, number];

export const COLOURS = {
  zoneLine: [124, 58, 237, 200] as Rgba,
  setbackLine: [234, 108, 0, 255] as Rgba,
  envelopeFill: [66, 153, 225, 46] as Rgba,
  envelopeEdge: [29, 100, 180, 230] as Rgba,
  designPassFill: [15, 148, 136, 235] as Rgba,
  designFailFill: [220, 38, 38, 235] as Rgba,
  designEdge: [255, 255, 255, 255] as Rgba,
  edgeCasing: [30, 41, 59, 230] as Rgba,
  edgePlain: [255, 255, 255, 255] as Rgba,
  edgeRoad: [255, 122, 0, 255] as Rgba,
  edgeHover: [250, 204, 21, 255] as Rgba,
  edgeInvalid: [220, 38, 38, 255] as Rgba,
  handleFill: [255, 255, 255, 255] as Rgba,
  handleLine: [30, 41, 59, 255] as Rgba,
};
