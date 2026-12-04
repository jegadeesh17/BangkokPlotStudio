// On a phone the legend is a button that opens and closes it; on a wider screen the CSS shows it all the time.
// Whatever the screen, it measures the map credits box and publishes how much room that box takes at the bottom of the map,
// so the stylesheet can keep a narrow screen's legend above it instead of on top of it.
export function initLegend(legend: HTMLElement): void {
  const toggle = legend.querySelector<HTMLButtonElement>('.legend-toggle');
  if (!toggle) throw new Error('The legend is missing its toggle button');
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    legend.classList.toggle('is-open', open);
  });
  const area = legend.parentElement;
  if (area) keepClearOfCredits(legend, area);
}

const CLEARANCE_PROPERTY = '--credits-clearance';

function keepClearOfCredits(legend: HTMLElement, area: HTMLElement): void {
  let watched: Element | null = null;
  const measure = (): void => {
    const credits = area.querySelector('.maplibregl-ctrl-attrib');
    if (credits !== watched) {
      // The credits box is created and rewritten by the map, so follow whichever one is there now.
      if (watched) resize.unobserve(watched);
      watched = credits;
      if (credits) resize.observe(credits);
    }
    if (!credits) {
      legend.style.removeProperty(CLEARANCE_PROPERTY);
      return;
    }
    // The distance from the bottom of the map to the top of the credits box, including the box's own margin.
    const clearance = Math.max(0, area.getBoundingClientRect().bottom - credits.getBoundingClientRect().top);
    legend.style.setProperty(CLEARANCE_PROPERTY, `${Math.ceil(clearance)}px`);
  };
  const resize = new ResizeObserver(measure);
  resize.observe(area);
  // Opening the credits changes a class, and the map rewrites their text when a source reports it.
  new MutationObserver(measure).observe(area, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  measure();
}
