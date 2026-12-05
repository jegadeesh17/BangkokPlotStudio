// Scene colours as deck.gl RGBA. Tuned for legibility over the grey OpenFreeMap buildings.
export type Rgba = [number, number, number, number];

export const COLOURS = {
  // Zone outline: purple (the legend swatch) on a light halo. The faded pair is used once a plot is closed, so the plot reads first.
  zoneLine: [124, 58, 237, 255] as Rgba,
  zoneCasing: [255, 255, 255, 230] as Rgba,
  zoneLineFaded: [124, 58, 237, 150] as Rgba,
  zoneCasingFaded: [255, 255, 255, 110] as Rgba,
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
  previewLine: [255, 255, 255, 255] as Rgba,
  previewCasing: [30, 41, 59, 200] as Rgba,
  closeRing: [250, 204, 21, 255] as Rgba,
  closeLabel: [255, 255, 255, 255] as Rgba,
  closeLabelBackground: [30, 41, 59, 235] as Rgba,
};

// Open space: the plot's uncovered ground, a muted warm stone. The legend swatch (--sw-open-space in style.css) matches it.
export const OPEN_SPACE: Rgba = [196, 178, 148, 255];

// Same stack as the page (--font in style.css), for the one piece of text drawn on the map.
export const LABEL_FONT = "system-ui, 'Segoe UI', 'Leelawadee UI', Tahoma, sans-serif";
