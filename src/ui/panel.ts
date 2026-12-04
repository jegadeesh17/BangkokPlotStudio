// The side panel: guidance, road widths, the rules list, and both designs with their checklists.
// Built with plain DOM. Each section is rebuilt only when what it shows changes, so typing in the road-width box is never interrupted.
import type { AppAction, AppState, Regime } from '../app/store';
import type { Frame } from '../app/scheduler';
import { MAX_VERTICES } from '../editor/editor-reducer';
import type { CheckLine, Design, EvaluateResult, Issue, RuleLine } from '../rules';
import { h } from './dom';
import type { Child } from './dom';
import { formatArea, formatLength, formatMetres, formatRequirement, formatValue, superscriptUnits } from './format';

export interface Panel {
  render(frame: Frame): void;
}

type Dispatch = (action: AppAction) => void;

interface RoadRow {
  el: HTMLElement;
  title: HTMLElement;
  hint: HTMLElement;
  input: HTMLInputElement;
  error: HTMLElement;
}

export function createPanel(root: HTMLElement, dispatch: Dispatch): Panel {
  root.replaceChildren();
  const stepEl = h('section', { class: 'block step', 'aria-live': 'polite' });
  const messagesEl = h('div', { class: 'messages', role: 'status' });
  const roadsEl = h('section', { class: 'block roads', hidden: true, 'aria-labelledby': 'roads-heading' });
  const roadList = h('div', { class: 'road-list' });
  roadsEl.append(h('h2', { id: 'roads-heading' }, 'Road frontage'), roadList);
  const buildingTypeEl = h(
    'div',
    { class: 'building-type' },
    h('span', { class: 'label' }, 'Building type'),
    h('strong', {}, 'Condominium'),
  );
  const resultsEl = h('div', { class: 'results' });

  root.append(
    h(
      'header',
      { class: 'panel-head' },
      h('h1', {}, 'Bangkok Plot Studio'),
      h('p', { class: 'sub' }, 'Zone ย.10-7, Sukhumvit Soi 16–24'),
    ),
    buildingTypeEl,
    stepEl,
    messagesEl,
    roadsEl,
    resultsEl,
  );

  root.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-action]');
    if (!button || button.hasAttribute('disabled')) return;
    const action = button.dataset.action ?? '';
    if (action === 'close') dispatch({ type: 'closePlot' });
    else if (action === 'cancel') dispatch({ type: 'cancelDrawing' });
    else if (action === 'clear') dispatch({ type: 'clearPlot' });
    else if (action === 'show-A' || action === 'show-B') dispatch({ type: 'showDesign', regime: action.slice(-1) as Regime });
    else if (action === 'remove-road') dispatch({ type: 'toggleRoadEdge', index: Number(button.dataset.edge) });
  });
  root.addEventListener('input', (event) => {
    const input = event.target as HTMLInputElement;
    if (input.dataset.roadEdge === undefined) return;
    dispatch({ type: 'setRoadWidthText', edgeIndex: Number(input.dataset.roadEdge), text: input.value });
  });

  const rows = new Map<number, RoadRow>();
  let lastStep = '';
  let lastMessages = '';
  let lastResult: EvaluateResult | null | undefined;
  let lastShown: Regime | undefined;

  function renderStep(state: AppState, result: EvaluateResult | null): void {
    const { vertices, closed, roads } = state.editor;
    const key = JSON.stringify([vertices.length, closed, roads.length, roads.some((r) => r.widthM !== null), summary(result)]);
    if (key === lastStep) return;
    lastStep = key;

    const children: Child[] = [];
    if (vertices.length === 0) {
      children.push(
        h('h2', {}, 'Draw your plot'),
        h('p', {}, 'Click the map to place each corner of the plot. Click the first corner again, press Enter or double-click to close it. Escape starts over.'),
      );
    } else if (!closed) {
      children.push(
        h('h2', {}, 'Drawing the plot'),
        h('p', {}, `${vertices.length} of ${MAX_VERTICES} points placed. ${vertices.length < 3 ? 'Place at least 3 points.' : 'Close the plot when the outline is complete.'}`),
        h(
          'div',
          { class: 'actions' },
          h('button', { type: 'button', class: 'btn primary', 'data-action': 'close', disabled: vertices.length < 3 }, 'Close plot'),
          h('button', { type: 'button', class: 'btn', 'data-action': 'cancel' }, 'Cancel drawing'),
        ),
      );
    } else if (result?.status === 'invalid') {
      children.push(
        h('h2', {}, 'This plot cannot be used'),
        issueList(result.issues),
        h('p', { class: 'muted' }, 'Drag a corner to fix the outline, or clear the plot and draw it again.'),
        clearButton(),
      );
    } else {
      const facts = result ? result.plot : null;
      const needsRoad = !roads.some((r) => r.widthM !== null);
      children.push(
        h('h2', {}, 'Plot'),
        facts &&
          h(
            'dl',
            { class: 'facts' },
            h('div', {}, h('dt', {}, 'Area'), h('dd', {}, formatArea(facts.areaM2))),
            h('div', {}, h('dt', {}, 'Perimeter'), h('dd', {}, formatLength(facts.perimeterM))),
          ),
        needsRoad &&
          h(
            'p',
            { class: 'prompt' },
            roads.length === 0 ? 'Click the plot edge that faces the road.' : 'Enter the width of the road below.',
          ),
        clearButton(),
      );
    }
    stepEl.replaceChildren(...children.filter(isNode));
  }

  function renderMessages(state: AppState, result: EvaluateResult | null): void {
    const warnings = result && result.status !== 'invalid' ? result.warnings : [];
    const key = JSON.stringify([state.editor.notice, warnings.map((w) => w.message)]);
    if (key === lastMessages) return;
    lastMessages = key;
    const children: Node[] = [];
    if (state.editor.notice) children.push(h('p', { class: 'callout notice' }, state.editor.notice));
    for (const warning of warnings) children.push(h('p', { class: 'callout warning' }, warning.message));
    messagesEl.replaceChildren(...children);
  }

  function renderRoads(state: AppState, result: EvaluateResult | null): void {
    const show = state.editor.closed && result?.status !== 'invalid';
    roadsEl.hidden = !show || state.editor.roads.length === 0;
    const wanted = show ? state.editor.roads : [];
    for (const [edge, row] of rows) {
      if (!wanted.some((r) => r.edgeIndex === edge)) {
        row.el.remove();
        rows.delete(edge);
      }
    }
    const lengths = result && result.status !== 'invalid' ? result.plot.edgeLengthsM : [];
    wanted.forEach((road, order) => {
      let row = rows.get(road.edgeIndex);
      let created = false;
      if (!row) {
        row = createRoadRow(road.edgeIndex);
        rows.set(road.edgeIndex, row);
        created = true;
      }
      roadList.append(row.el); // appending an existing child moves it, which keeps the rows in chosen order
      row.title.textContent = `Road ${order + 1}`;
      const length = lengths[road.edgeIndex];
      row.hint.textContent = `Plot edge ${road.edgeIndex + 1}${length === undefined ? '' : `, ${formatLength(length)} long`}`;
      if (document.activeElement !== row.input && row.input.value !== road.text) row.input.value = road.text;
      row.error.textContent = road.error ?? '';
      row.error.hidden = road.error === null;
      row.input.setAttribute('aria-invalid', road.error === null ? 'false' : 'true');
      if (created) row.input.focus();
    });
  }

  function renderResults(state: AppState, result: EvaluateResult | null): void {
    if (result === lastResult && state.shown === lastShown) return;
    lastResult = result;
    lastShown = state.shown;
    if (!result || result.status === 'invalid') {
      resultsEl.replaceChildren();
      return;
    }
    const children: Node[] = [];
    if (result.status === 'ok') children.push(designsSection(result, state.shown));
    children.push(rulesSection(result.rules));
    resultsEl.replaceChildren(...children);
  }

  function clearButton(): HTMLElement {
    return h('button', { type: 'button', class: 'btn', 'data-action': 'clear' }, 'Clear plot');
  }

  return {
    render({ state, result }) {
      renderStep(state, result);
      renderMessages(state, result);
      renderRoads(state, result);
      renderResults(state, result);
    },
  };
}

function isNode(child: Child): child is Node | string {
  return child !== null && child !== undefined && child !== false;
}

function summary(result: EvaluateResult | null): string {
  if (!result) return 'none';
  if (result.status === 'invalid') return `invalid:${result.issues.map((i) => i.message).join('|')}`;
  return `${result.status}:${result.plot.areaM2}:${result.plot.perimeterM}`;
}

function issueList(issues: readonly Issue[]): HTMLElement {
  return h('ul', { class: 'issues' }, ...issues.map((issue) => h('li', {}, superscriptUnits(issue.message))));
}

function createRoadRow(edgeIndex: number): RoadRow {
  const id = `road-width-${edgeIndex}`;
  const title = h('span', { class: 'road-title' });
  const hint = h('span', { class: 'road-hint' });
  const input = h('input', {
    id,
    type: 'text',
    inputmode: 'decimal',
    autocomplete: 'off',
    'data-road-edge': String(edgeIndex),
    'aria-describedby': `${id}-error`,
  });
  const error = h('p', { class: 'field-error', id: `${id}-error`, role: 'alert', hidden: true });
  const el = h(
    'div',
    { class: 'road-row' },
    h('div', { class: 'road-head' }, title, hint),
    h(
      'div',
      { class: 'road-field' },
      h('label', { for: id }, 'Road width'),
      h('div', { class: 'input-unit' }, input, h('span', { class: 'unit', 'aria-hidden': 'true' }, 'm')),
      h('button', { type: 'button', class: 'btn quiet', 'data-action': 'remove-road', 'data-edge': String(edgeIndex) }, 'Remove'),
    ),
    error,
  );
  return { el, title, hint, input, error };
}

function rulesSection(rules: readonly RuleLine[]): HTMLElement {
  return h(
    'section',
    { class: 'block rules', 'aria-labelledby': 'rules-heading' },
    h('h2', { id: 'rules-heading' }, 'Rules for this plot'),
    h(
      'ul',
      { class: 'rule-list' },
      ...rules.map((rule) =>
        h(
          'li',
          { class: 'rule' },
          h('div', { class: 'rule-head' }, h('span', { class: 'rule-name' }, rule.label), h('strong', { class: 'num' }, formatValue(rule.valueForPlot, rule.unit))),
          h('p', { class: 'rule-limit' }, superscriptUnits(rule.limit)),
          h('p', { class: 'rule-source' }, `${rule.source.document}, ${rule.source.clause}`),
        ),
      ),
    ),
  );
}

function designsSection(result: Extract<EvaluateResult, { status: 'ok' }>, shown: Regime): HTMLElement {
  const toggle = h(
    'div',
    { class: 'segmented', role: 'group', 'aria-label': 'Design shown on the map' },
    ...(['A', 'B'] as const).map((regime) => {
      const design = result.regimes[regime].design;
      return h(
        'button',
        { type: 'button', class: 'seg', 'data-action': `show-${regime}`, 'aria-pressed': String(shown === regime) },
        design.name,
      );
    }),
  );
  return h(
    'section',
    { class: 'block designs', 'aria-labelledby': 'designs-heading' },
    h('h2', { id: 'designs-heading' }, 'Concept designs'),
    h('p', { class: 'muted' }, 'Choose which design and envelope to show on the map. Both checklists stay here.'),
    toggle,
    ...(['A', 'B'] as const).map((regime) => designCard(result.regimes[regime].design, result.regimes[regime].envelope.buildable, shown === regime)),
  );
}

function designCard(design: Design, buildable: boolean, shown: boolean): HTMLElement {
  const stats: [string, string][] = [
    ['Floor area', formatArea(design.totalFloorAreaM2)],
    ['Height', formatMetres(design.heightM)],
    ['Footprint', formatArea(design.footprintAreaM2)],
    ['Open space', formatArea(design.openSpaceM2)],
  ];
  return h(
    'article',
    { class: `design${shown ? ' is-shown' : ''}`, 'aria-labelledby': `design-${design.id}` },
    h(
      'header',
      { class: 'design-head' },
      h('h3', { id: `design-${design.id}` }, design.name),
      badge(design.pass),
    ),
    !buildable && h('p', { class: 'callout warning' }, 'No buildable area for this design after the setbacks.'),
    h('dl', { class: 'facts' }, ...stats.map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', { class: 'num' }, value)))),
    ...design.notes.map((note) => h('p', { class: 'note' }, superscriptUnits(note))),
    h('ul', { class: 'checklist' }, ...design.checklist.map(checkItem)),
    floorTable(design),
  );
}

function badge(pass: boolean): HTMLElement {
  return h('span', { class: `badge ${pass ? 'pass' : 'fail'}` }, pass ? 'Pass' : 'Fail');
}

function checkItem(line: CheckLine): HTMLElement {
  const required = formatRequirement(line.required.comparator, line.required.value, line.required.unit);
  return h(
    'li',
    { class: `check ${line.pass ? 'pass' : 'fail'}` },
    h('div', { class: 'check-head' }, h('span', { class: 'check-label' }, line.label), badge(line.pass)),
    h('p', { class: 'check-values num' }, `Required ${required}. Achieved ${formatValue(line.achieved.value, line.achieved.unit)}.`),
    line.reason && h('p', { class: 'check-reason' }, superscriptUnits(line.reason)),
  );
}

function floorTable(design: Design): HTMLElement {
  const total = design.floors.reduce((sum, f) => sum + f.areaM2, 0);
  return h(
    'details',
    { class: 'floors' },
    h('summary', {}, `Floors (${design.floors.length})`),
    h(
      'table',
      {},
      h('caption', { class: 'sr-only' }, `Floor areas of design ${design.id}`),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Floor'), h('th', { scope: 'col' }, 'Height range'), h('th', { scope: 'col', class: 'right' }, 'Area'))),
      h(
        'tbody',
        {},
        ...design.floors.map((f) =>
          h(
            'tr',
            {},
            h('th', { scope: 'row' }, String(f.level)),
            h('td', { class: 'num' }, `${f.baseM}–${f.topM} m`),
            h('td', { class: 'num right' }, formatArea(f.areaM2)),
          ),
        ),
      ),
      h('tfoot', {}, h('tr', {}, h('th', { scope: 'row', colspan: '2' }, 'Total'), h('td', { class: 'num right' }, formatArea(total)))),
    ),
  );
}
