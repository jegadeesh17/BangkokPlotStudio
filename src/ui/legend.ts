// On a phone the legend is a button that opens and closes it; on a wider screen the CSS shows it all the time.
export function initLegend(legend: HTMLElement): void {
  const toggle = legend.querySelector<HTMLButtonElement>('.legend-toggle');
  if (!toggle) throw new Error('The legend is missing its toggle button');
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    legend.classList.toggle('is-open', open);
  });
}
