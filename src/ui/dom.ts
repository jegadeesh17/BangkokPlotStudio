// A tiny element builder. Text goes in as text nodes, never as HTML.
export type Child = Node | string | null | undefined | false;
export type Props = Record<string, string | boolean | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    el.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

/** The part of `window.matchMedia` the hint needs, so a test can pass a stand-in. */
export type MatchMedia = (query: string) => { matches: boolean };

/**
 * Whether to tell the user that drawing needs a mouse or touch screen. Only a device that reports no pointer at all (any-pointer: none)
 * cannot draw; a mouse reports a fine pointer and a touch screen a coarse one. Without matchMedia we cannot tell, so the hint stays hidden.
 */
export function drawingHintVisible(matchMedia: MatchMedia | undefined): boolean {
  return typeof matchMedia === 'function' && matchMedia('(any-pointer: none)').matches;
}
