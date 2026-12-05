// The side panel: guidance, road widths, the rules list, and both designs with their checklists.
// Built with plain DOM. Each section is rebuilt only when what it shows changes, so typing in the road-width box is never interrupted.
import { EXAMPLES, findExample } from '../app/examples';
import type { ExamplePlot } from '../app/examples';
import type { WhatIfSet } from '../app/what-if';
import type { AppAction, AppState, Regime } from '../app/store';
import type { Frame } from '../app/scheduler';
import { MAX_VERTICES } from '../editor/editor-reducer';
import type { BuildingType, CheckLine, Design, EnvelopeStageId, EvaluateResult, Issue, RuleId, RuleLine } from '../rules';
import { drawingHintVisible, h } from './dom';
import type { Child } from './dom';
import { formatArea, formatLength, formatMetres, formatRequirement, formatThaiArea, formatValue, superscriptUnits } from './format';
import { floorAreaLimits, openSpaceNeeds, ruleCopy } from './rule-copy';
import { STAGE_IDS, STAGE_LABELS, stageCaption } from './stepper';
import { buildSummary, fillWhatIf } from './summary';
import { designLabel, designVerdict, tooSmallMessage } from './verdict';
import { linesAfterResultChange, whatIfLines } from './what-if-lines';

export interface Panel {
  render(frame: Frame): void;
  /** Closes every rule "Details" disclosure the user has opened: a new plot starts with all of them closed (AC-108). */
  closeRuleDetails(): void;
  /**
   * Shows the what-if lines for the result now on screen, or none for null. Only the list under the summary table changes, so
   * the road-width boxes are not rebuilt and typing in one keeps its focus.
   */
  renderWhatIf(set: WhatIfSet | null): void;
}

type Dispatch = (action: AppAction) => void;

export interface PanelOptions {
  /** Moves the camera back to the plot; the panel button calls it. */
  onRecentre(): void;
  /** Loads an example plot and frames the camera on it. */
  onLoadExample(example: ExamplePlot): void;
  /** Copies the shareable link; rejects when the browser refuses. */
  onCopyLink(): Promise<void>;
}

const BUILDING_TYPES: readonly { value: BuildingType; label: string }[] = [
  { value: 'condominium', label: 'Condominium' },
  { value: 'office', label: 'Office' },
];

const REGIMES: readonly Regime[] = ['A', 'B'];

/** The parts of the designs section that change when the user picks the other design, so they can change in place. */
interface DesignsView {
  tabs: Record<Regime, HTMLElement>;
  verdicts: Record<Regime, HTMLElement>;
  panels: Record<Regime, HTMLElement>;
}

interface RoadRow {
  el: HTMLElement;
  title: HTMLElement;
  suggestedTag: HTMLElement;
  hint: HTMLElement;
  input: HTMLInputElement;
  slider: HTMLInputElement;
  error: HTMLElement;
}

/** The road-width slider spans every rule threshold from the 6 m band to 20 m; any width the width rule accepts can still be typed. */
export const ROAD_SLIDER = { min: 3, max: 30, step: 0.5 } as const;

/** Where the slider sits for a road's last valid width: the nearest step, held at the ends for a width outside the range. */
export function roadSliderValue(widthM: number | null): number {
  if (widthM === null) return ROAD_SLIDER.min;
  const stepped = Math.round(widthM / ROAD_SLIDER.step) * ROAD_SLIDER.step;
  return Math.min(ROAD_SLIDER.max, Math.max(ROAD_SLIDER.min, stepped));
}

export function createPanel(root: HTMLElement, dispatch: Dispatch, options: PanelOptions): Panel {
  root.replaceChildren();
  const stepEl = h('section', { class: 'block step', 'aria-live': 'polite' });
  // Notices (a damaged link, a plot that cannot close yet) sit above the step so they are seen first; warnings about the plot follow it.
  const noticeEl = h('div', { class: 'messages', role: 'status' });
  const messagesEl = h('div', { class: 'messages', role: 'status' });
  const roadsEl = h('section', { class: 'block roads', hidden: true, 'aria-labelledby': 'roads-heading' });
  const roadList = h('div', { class: 'road-list' });
  roadsEl.append(h('h2', { id: 'roads-heading' }, 'Road frontage'), roadList);
  const typeInputs = new Map<string, HTMLInputElement>();
  const buildingTypeEl = h(
    'div',
    { class: 'choice-group building-type', role: 'radiogroup', 'aria-labelledby': 'building-type-label' },
    h('p', { id: 'building-type-label', class: 'group-label' }, 'Building type'),
    h(
      'div',
      { class: 'choice-row two' },
      ...BUILDING_TYPES.map(({ value, label }) => {
        const option = radioOption('building-type', value, 'seg-choice', label);
        typeInputs.set(value, option.input);
        return option.label;
      }),
    ),
  );
  const examplesEl = h(
    'section',
    { class: 'examples', 'aria-labelledby': 'examples-heading' },
    h('h2', { id: 'examples-heading', class: 'small-heading' }, 'Try an example plot'),
    h(
      'div',
      { class: 'example-list' },
      ...EXAMPLES.map((example) => h('button', { type: 'button', class: 'btn', 'data-action': 'example', 'data-example': example.id }, example.label)),
    ),
  );
  const linkAnnouncer = h('p', { class: 'sr-only', role: 'status' });
  const stepper = createStepper();
  const resultsEl = h('div', { class: 'results' });
  // Rule Details the user has opened. The results are rebuilt on every road-width keystroke and corner drag; this keeps them open (AC-98).
  const openRules = new Set<RuleId>();

  root.append(
    h(
      'header',
      { class: 'panel-head' },
      h('h1', {}, 'Bangkok Plot Studio'),
      h('p', { class: 'sub' }, 'Zone ย.10-7, Sukhumvit Soi 16–24'),
    ),
    buildingTypeEl,
    examplesEl,
    noticeEl,
    stepEl,
    messagesEl,
    roadsEl,
    resultsEl,
    linkAnnouncer,
  );

  root.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-action]');
    if (!button || button.hasAttribute('disabled')) return;
    const action = button.dataset.action ?? '';
    // A new plot, or none, starts with every Details closed again.
    if (action === 'close' || action === 'cancel' || action === 'clear' || action === 'example') openRules.clear();
    if (action === 'close') dispatch({ type: 'closePlot' });
    else if (action === 'cancel') dispatch({ type: 'cancelDrawing' });
    else if (action === 'clear') dispatch({ type: 'clearPlot' });
    else if (action === 'show-A' || action === 'show-B') dispatch({ type: 'showDesign', regime: action.slice(-1) as Regime });
    else if (action === 'recentre') options.onRecentre();
    else if (action === 'example') {
      const example = findExample(button.dataset.example ?? '');
      if (example) options.onLoadExample(example);
    } else if (action === 'copy-link') void copyLink(button);
    else if (action === 'remove-road') dispatch({ type: 'removeRoadEdge', index: Number(button.dataset.edge) });
  });
  // "toggle" does not bubble, so it is caught on the way down. A rule's Details opening or closing is remembered by rule id.
  root.addEventListener(
    'toggle',
    (event) => {
      const details = event.target as Element;
      const id = details.matches('details.rule-details') ? (details.getAttribute('data-rule') as RuleId | null) : null;
      if (!id) return;
      if ((details as HTMLDetailsElement).open) openRules.add(id);
      else openRules.delete(id);
    },
    true,
  );
  // Tabs: arrow keys move between them and select as they go; Home and End jump to the first and last.
  root.addEventListener('keydown', (event) => {
    const tab = (event.target as Element).closest<HTMLElement>('[role="tab"]');
    if (!tab || !designsView) return;
    const current = REGIMES.indexOf(tab.dataset.regime as Regime);
    let next: number;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % REGIMES.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + REGIMES.length) % REGIMES.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = REGIMES.length - 1;
    else return;
    event.preventDefault();
    dispatch({ type: 'showDesign', regime: REGIMES[next] });
    designsView.tabs[REGIMES[next]].focus();
  });
  // Native radio groups give arrow-key movement; the store is told when the selection changes.
  root.addEventListener('change', (event) => {
    const input = event.target as HTMLInputElement;
    if (input.type !== 'radio' || !input.checked) return;
    if (input.name === 'building-type') {
      const type = BUILDING_TYPES.find((t) => t.value === input.value);
      if (type) dispatch({ type: 'setBuildingType', buildingType: type.value });
    } else if (input.name === 'rule-step') {
      const stage = STAGE_IDS.find((id) => id === input.value);
      if (stage) dispatch({ type: 'showStage', stage });
    }
  });
  // The box and the slider dispatch the same action: the slider's value goes in as the text a user would have typed.
  root.addEventListener('input', (event) => {
    const input = event.target as HTMLInputElement;
    const edge = input.dataset.roadEdge ?? input.dataset.roadSlider;
    if (edge === undefined) return;
    dispatch({ type: 'setRoadWidthText', edgeIndex: Number(edge), text: input.value });
  });

  const rows = new Map<number, RoadRow>();
  let lastStep = '';
  let lastNotice: string | null | undefined;
  let lastMessages = '';
  let lastResult: EvaluateResult | null | undefined;
  let lastShown: Regime | undefined;
  let designsView: DesignsView | null = null;
  // The what-if lines on screen. After a plot or road-width change they stay, marked as pending, until lines for the new result arrive; after a building-type change they are cleared.
  let whatIf: { lines: string[]; pending: boolean } = { lines: [], pending: false };
  let shownOk: { result: Extract<EvaluateResult, { status: 'ok' }>; buildingType: BuildingType } | null = null;

  function renderStep(state: AppState, result: EvaluateResult | null, error: string | null): void {
    const { vertices, closed, roads } = state.editor;
    const key = JSON.stringify([vertices.length, closed, roads.length, roads.some((r) => r.widthM !== null), roads.some((r) => r.suggested), summary(result), error !== null]);
    if (key === lastStep) return;
    lastStep = key;

    const children: Child[] = [];
    if (error !== null) {
      children.push(
        h('h2', {}, 'The calculation failed'),
        h('p', { class: 'callout error' }, 'The rules engine hit an error, so no envelope or designs are shown for this plot.'),
        h('p', { class: 'muted' }, 'Change a road width, drag a corner to try a different outline, or clear the plot and draw it again.'),
        clearButton(),
      );
    } else if (vertices.length === 0) {
      children.push(
        h('h2', {}, 'Draw your plot'),
        h('p', {}, 'Click the map to place each corner of the plot. Click the first corner again, press Enter or double-click to close it. Escape starts over.'),
        drawingHintVisible(typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : undefined) && h('p', { class: 'muted' }, 'Drawing needs a mouse or touch screen.'),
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
            h('div', {}, h('dt', {}, 'Area'), h('dd', {}, formatArea(facts.areaM2), h('span', { class: 'thai-area' }, formatThaiArea(facts.areaM2)))),
            h('div', {}, h('dt', {}, 'Perimeter'), h('dd', {}, formatLength(facts.perimeterM))),
          ),
        needsRoad &&
          h(
            'p',
            { class: 'prompt' },
            roads.length === 0
              ? 'Click the plot edge that faces the road.'
              : roads.some((r) => r.suggested)
                ? 'Suggested road edge. Enter its width below, or click a different edge.'
                : 'Enter the width of the road below.',
          ),
        h('div', { class: 'actions' }, recentreButton(), result?.status === 'ok' && copyLinkButton(), clearButton()),
      );
    }
    stepEl.replaceChildren(...children.filter(isNode));
  }

  function renderMessages(state: AppState, result: EvaluateResult | null, error: string | null): void {
    const warnings = error === null && result && result.status !== 'invalid' ? result.warnings : [];
    if (state.editor.notice !== lastNotice) {
      lastNotice = state.editor.notice;
      noticeEl.replaceChildren(...(state.editor.notice ? [h('p', { class: 'callout notice' }, state.editor.notice)] : []));
    }
    const key = JSON.stringify(warnings.map((w) => w.message));
    if (key === lastMessages) return;
    lastMessages = key;
    messagesEl.replaceChildren(...warnings.map((warning) => h('p', { class: 'callout warning' }, warning.message)));
  }

  // The rows stay while the engine reports an error, so a road width that triggered it can be corrected (AC-88).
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
      // Only touch the DOM when a row is new or out of order: moving a node that holds focus makes the browser blur it,
      // which would drop the user out of the road-width box after every keystroke.
      if (roadList.children[order] !== row.el) roadList.insertBefore(row.el, roadList.children[order] ?? null);
      row.title.textContent = `Road ${order + 1}`;
      row.suggestedTag.hidden = !road.suggested;
      const length = lengths[road.edgeIndex];
      row.hint.textContent = `Plot edge ${road.edgeIndex + 1}${length === undefined ? '' : `, ${formatLength(length)} long`}`;
      if (document.activeElement !== row.input && row.input.value !== road.text) row.input.value = road.text;
      row.error.textContent = road.error ?? '';
      row.error.hidden = road.error === null;
      row.input.setAttribute('aria-invalid', road.error === null ? 'false' : 'true');
      // The slider follows the last valid width and is updated in place, so a keystroke in the box never rebuilds the row.
      const position = roadSliderValue(road.widthM);
      if (row.slider.valueAsNumber !== position) row.slider.value = String(position);
      row.slider.setAttribute('aria-label', `Width of ${row.title.textContent}`);
      row.slider.setAttribute('aria-valuetext', road.widthM === null ? 'No width entered' : formatLength(road.widthM));
      // A box that still needs a width takes focus; a loaded example already has its widths, so focus stays where the user clicked.
      if (created && road.widthM === null) row.input.focus();
    });
  }

  // The title the road row for a plot edge shows ("Road 1"), so a what-if line names the road the way the list does.
  function roadTitle(edgeIndex: number): string | undefined {
    return rows.get(edgeIndex)?.title.textContent ?? undefined;
  }

  function renderResults(state: AppState, result: EvaluateResult | null): void {
    if (result === lastResult) {
      // Only the chosen design changed: switch tabs and cards in place, which keeps focus and any open floor table.
      if (state.shown !== lastShown) {
        lastShown = state.shown;
        syncShown(state.shown);
      }
      return;
    }
    lastResult = result;
    lastShown = state.shown;
    designsView = null;
    const earlierType = shownOk?.buildingType ?? null;
    shownOk = result?.status === 'ok' ? { result, buildingType: state.buildingType } : null;
    // With no ok result there is nothing to compare; otherwise the earlier lines stay dimmed or are cleared (see linesAfterResultChange).
    whatIf = shownOk === null ? { lines: [], pending: false } : linesAfterResultChange(whatIf.lines, earlierType, state.buildingType);
    if (!result || result.status === 'invalid') {
      resultsEl.replaceChildren();
      return;
    }
    const children: Node[] = [];
    if (result.status === 'ok') {
      // The summary comes first: the answer a developer opened the tool for, before the designs and the rules behind it (AC-94).
      children.push(buildSummary(result, state.buildingType, whatIf));
      const section = designsSection(result, state.buildingType, stepper.el);
      designsView = section.view;
      children.push(section.el);
    }
    children.push(rulesSection(result, openRules));
    resultsEl.replaceChildren(...children);
    syncShown(state.shown);
  }

  function syncShown(shown: Regime): void {
    if (!designsView) return;
    for (const regime of REGIMES) {
      const selected = regime === shown;
      const tab = designsView.tabs[regime];
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      designsView.panels[regime].hidden = !selected;
      designsView.verdicts[regime].classList.toggle('is-shown', selected);
    }
  }

  function recentreButton(): HTMLElement {
    return h('button', { type: 'button', class: 'btn', 'data-action': 'recentre' }, 'Recentre on plot');
  }

  function clearButton(): HTMLElement {
    return h('button', { type: 'button', class: 'btn', 'data-action': 'clear' }, 'Clear plot');
  }

  return {
    closeRuleDetails() {
      openRules.clear();
      // The results stay as they are when the new plot gives the same ones, so close what is on screen as well.
      for (const details of root.querySelectorAll<HTMLDetailsElement>('details.rule-details[open]')) details.open = false;
    },
    renderWhatIf(set) {
      whatIf = { lines: set === null || shownOk === null ? [] : whatIfLines(shownOk.result, set, shownOk.buildingType, roadTitle), pending: false };
      const list = resultsEl.querySelector<HTMLElement>('.what-if');
      if (list) fillWhatIf(list, whatIf.lines, whatIf.pending);
    },
    render({ state, result, error }) {
      syncBuildingType(state.buildingType);
      renderStep(state, result, error);
      renderMessages(state, result, error);
      renderRoads(state, result);
      renderResults(state, result);
      syncStepper(state, result);
    },
  };

  function syncBuildingType(type: BuildingType): void {
    for (const [value, input] of typeInputs) input.checked = value === type;
  }

  function syncStepper(state: AppState, result: EvaluateResult | null): void {
    const stage = result?.status === 'ok' ? result.regimes[state.shown].envelope.stages?.find((s) => s.id === state.step) : undefined;
    stepper.update(state.step, stage && result?.status === 'ok' ? stageCaption(stage, state.shown, state.buildingType, floorAreaLimits(result.rules)) : '');
  }

  // The link is the page address, written just before it is copied; the button says what happened and goes back after a moment.
  async function copyLink(button: HTMLElement): Promise<void> {
    const original = button.textContent ?? 'Copy link';
    let message = LINK_COPIED;
    try {
      await options.onCopyLink();
    } catch (cause) {
      console.error('Copying the link failed', cause);
      message = LINK_COPY_FAILED;
    }
    button.textContent = message;
    button.classList.toggle('is-failed', message !== LINK_COPIED);
    linkAnnouncer.textContent = message;
    window.setTimeout(() => {
      button.textContent = original;
      button.classList.remove('is-failed');
      linkAnnouncer.textContent = '';
    }, LINK_MESSAGE_MS);
  }
}

const LINK_MESSAGE_MS = 2200;
const LINK_COPIED = 'Link copied';
const LINK_COPY_FAILED = 'Copy failed: copy the address bar instead.';

function copyLinkButton(): HTMLElement {
  return h('button', { type: 'button', class: 'btn copy-link', 'data-action': 'copy-link' }, 'Copy link');
}

/** One option of a native radio group, drawn as a button. The input stays in the page so arrow keys and screen readers work. */
function radioOption(name: string, value: string, className: string, ...content: Child[]): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = h('input', { type: 'radio', name, value, class: 'choice-input' });
  const label = h('label', { class: `choice ${className}` }, input, h('span', { class: 'choice-face' }, ...content));
  return { label, input };
}

interface Stepper {
  el: HTMLElement;
  update(step: EnvelopeStageId, caption: string): void;
}

/** The rule stepper: five radio steps in order, and a one-line caption for the selected one. Built once and moved into the designs section. */
function createStepper(): Stepper {
  const inputs = new Map<EnvelopeStageId, HTMLInputElement>();
  const faces = new Map<EnvelopeStageId, HTMLElement>();
  const options = STAGE_IDS.map((id, i) => {
    const option = radioOption('rule-step', id, 'step-choice', h('span', { class: 'step-num' }, String(i + 1)), h('span', { class: 'step-name' }, STAGE_LABELS[id]));
    inputs.set(id, option.input);
    faces.set(id, option.label);
    return option.label;
  });
  const caption = h('p', { class: 'step-caption', 'aria-live': 'polite' });
  const el = h(
    'div',
    { class: 'choice-group stepper', role: 'radiogroup', 'aria-labelledby': 'stepper-label' },
    h('p', { id: 'stepper-label', class: 'group-label' }, 'Apply the rules one at a time'),
    h('div', { class: 'choice-row five' }, ...options),
    caption,
  );
  let lastCaption = '';
  return {
    el,
    update(step, text) {
      const selected = STAGE_IDS.indexOf(step);
      STAGE_IDS.forEach((id, i) => {
        const input = inputs.get(id);
        if (input) input.checked = i === selected;
        // The rules up to the selected step are the ones applied to what the map shows.
        faces.get(id)?.classList.toggle('is-applied', i <= selected);
      });
      if (text !== lastCaption) {
        lastCaption = text;
        caption.textContent = text;
      }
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
  const suggestedTag = h('span', { class: 'tag suggested', hidden: true }, 'Suggested');
  const hint = h('span', { class: 'road-hint' });
  const input = h('input', {
    id,
    type: 'text',
    inputmode: 'decimal',
    autocomplete: 'off',
    'data-road-edge': String(edgeIndex),
    'aria-describedby': `${id}-error`,
  });
  const slider = h('input', {
    type: 'range',
    min: String(ROAD_SLIDER.min),
    max: String(ROAD_SLIDER.max),
    step: String(ROAD_SLIDER.step),
    value: String(ROAD_SLIDER.min),
    list: `${id}-marks`,
    'data-road-slider': String(edgeIndex),
    'aria-describedby': `${id}-slider-marks`,
  });
  // The marks sit at the thresholds the rules turn on. Each label is placed by its value in CSS, on the same scale as the track.
  const marks = h(
    'div',
    { class: 'road-marks', id: `${id}-slider-marks` },
    h('span', { class: 'road-mark', 'data-mark': '10' }, '10 m · tower'),
    h('span', { class: 'road-mark', 'data-mark': '12' }, '12 m · office over 5,000 m²'),
  );
  const markList = h(
    'datalist',
    { id: `${id}-marks` },
    h('option', { value: '10', label: '10 m · tower' }),
    h('option', { value: '12', label: '12 m · office over 5,000 m²' }),
  );
  const error = h('p', { class: 'field-error', id: `${id}-error`, role: 'alert', hidden: true });
  const el = h(
    'div',
    { class: 'road-row' },
    h('div', { class: 'road-head' }, h('div', { class: 'road-id' }, title, suggestedTag), hint),
    h(
      'div',
      { class: 'road-field' },
      h('label', { for: id }, 'Road width'),
      h('div', { class: 'input-unit' }, input, h('span', { class: 'unit', 'aria-hidden': 'true' }, 'm')),
      h('button', { type: 'button', class: 'btn quiet', 'data-action': 'remove-road', 'data-edge': String(edgeIndex) }, 'Remove'),
    ),
    h('div', { class: 'road-slider' }, slider, markList, marks),
    error,
  );
  return { el, title, suggestedTag, hint, input, slider, error };
}

// A rule that depends on the road shows no figure until a width is entered; say what is missing instead of a bare dash.
function ruleValue(rule: RuleLine): HTMLElement {
  if (rule.valueForPlot === null) return h('span', { class: 'rule-pending' }, 'Enter a road width');
  return h('strong', { class: 'num' }, formatValue(rule.valueForPlot, rule.unit));
}

// Each rule reads as a title, the plot's value and one plain sentence; the engine's limit text and source sit in a closed
// "Details" disclosure (AC-98). The open-space sentence names each design's own requirement when there is a result (AC-99).
function rulesSection(result: Exclude<EvaluateResult, { status: 'invalid' }>, openRules: ReadonlySet<RuleId>): HTMLElement {
  const needs = result.status === 'ok' ? openSpaceNeeds(result) : null;
  return h(
    'section',
    { class: 'block rules', 'aria-labelledby': 'rules-heading' },
    h('h2', { id: 'rules-heading' }, 'Rules for this plot'),
    h(
      'ul',
      { class: 'rule-list' },
      ...result.rules.map((rule) => {
        const copy = ruleCopy(rule, needs);
        return h(
          'li',
          { class: 'rule' },
          h('div', { class: 'rule-head' }, h('span', { class: 'rule-name' }, copy.title), ruleValue(rule)),
          h('p', { class: 'rule-plain' }, copy.sentence),
          h(
            'details',
            { class: 'rule-details', 'data-rule': rule.id, open: openRules.has(rule.id) },
            h('summary', {}, 'Details', h('span', { class: 'sr-only' }, ` for ${copy.title}`)),
            h('p', { class: 'rule-limit' }, superscriptUnits(rule.limit)),
            h('p', { class: 'rule-source' }, `${rule.source.document}, ${rule.source.clause}`),
          ),
        );
      }),
    ),
  );
}

/** Short tab text so both tabs fit on one line; the design card heading keeps the full design name (AC-100). */
const TAB_LABELS: Record<Regime, string> = { A: 'A · Mid-rise slab', B: 'B · Tower' };

function designsSection(result: Extract<EvaluateResult, { status: 'ok' }>, buildingType: BuildingType, stepperEl: HTMLElement): { el: HTMLElement; view: DesignsView } {
  const tabs = {} as Record<Regime, HTMLElement>;
  const verdicts = {} as Record<Regime, HTMLElement>;
  const panels = {} as Record<Regime, HTMLElement>;
  for (const regime of REGIMES) {
    const { design, envelope } = result.regimes[regime];
    tabs[regime] = h(
      'button',
      {
        type: 'button',
        role: 'tab',
        class: 'seg',
        id: `design-tab-${regime}`,
        'aria-controls': `design-panel-${regime}`,
        'aria-selected': 'false',
        tabindex: '-1',
        'data-action': `show-${regime}`,
        'data-regime': regime,
      },
      TAB_LABELS[regime],
    );
    const verdict = designVerdict(design, envelope.buildable, buildingType);
    verdicts[regime] = h(
      'li',
      { class: `verdict ${verdict.pass ? 'pass' : 'fail'}` },
      h('strong', {}, designLabel(design)),
      superscriptUnits(verdict.text.slice(designLabel(design).length)),
    );
    panels[regime] = h(
      'div',
      { role: 'tabpanel', id: `design-panel-${regime}`, 'aria-labelledby': `design-tab-${regime}`, hidden: true },
      designCard(design, envelope.buildable, buildingType),
    );
  }
  const el = h(
    'section',
    { class: 'block designs', 'aria-labelledby': 'designs-heading' },
    h('h2', { id: 'designs-heading' }, 'Concept designs'),
    h('p', { class: 'muted' }, 'Pick a design to see its envelope on the map and its checklist below.'),
    h('div', { class: 'segmented', role: 'tablist', 'aria-label': 'Design shown on the map' }, ...REGIMES.map((r) => tabs[r])),
    h('ul', { class: 'verdicts' }, ...REGIMES.map((r) => verdicts[r])),
    stepperEl,
    ...REGIMES.map((r) => panels[r]),
  );
  return { el, view: { tabs, verdicts, panels } };
}

function designCard(design: Design, buildable: boolean, buildingType: BuildingType): HTMLElement {
  const stats: [string, string][] = [
    ['Floor area', formatArea(design.totalFloorAreaM2)],
    ['Height', formatMetres(design.heightM)],
    ['Footprint', formatArea(design.footprintAreaM2)],
    ['Open space', formatArea(design.openSpaceM2)],
  ];
  return h(
    'article',
    { class: 'design', 'aria-labelledby': `design-${design.id}` },
    h(
      'header',
      { class: 'design-head' },
      h('h3', { id: `design-${design.id}` }, design.name),
      badge(design.pass),
    ),
    !buildable && h('p', { class: 'callout warning' }, 'No buildable area for this design after the setbacks.'),
    design.tooSmallForMinFloor && h('p', { class: 'callout warning' }, tooSmallMessage(design, buildingType)),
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
