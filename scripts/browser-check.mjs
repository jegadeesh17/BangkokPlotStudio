// Headless Chrome check of the production bundle (run `npm run build` first).
// Starts `vite preview`, opens /?test, draws plot P1 with a 12 m road through the test hook, checks the panel and the console,
// then draws a second plot with real mouse clicks to exercise picking. Needs Google Chrome installed; no browser download.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const PORT = 4180;
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BASE = `http://localhost:${PORT}/`;
const SHOT = process.env.SCREENSHOT_PATH ?? join(tmpdir(), 'plot-studio.png');
const SHOT_DIR = process.env.SHOT_DIR ?? tmpdir();
const SHOT_HINT = join(SHOT_DIR, 'plot-studio-closing-hint.png');
const SHOT_MOBILE = join(SHOT_DIR, 'plot-studio-mobile.png');
const SHOT_START = join(SHOT_DIR, 'plot-studio-start.png');
const SHOT_DESIGN_B = join(SHOT_DIR, 'plot-studio-design-b.png');
const SHOT_HEIGHT_PLANE = join(SHOT_DIR, 'plot-studio-height-plane.png');
const SHOT_SETBACKS = join(SHOT_DIR, 'plot-studio-setbacks.png');
const SHOT_SUMMARY = join(SHOT_DIR, 'plot-studio-summary.png');
const SHOT_SUMMARY_OFFICE = join(SHOT_DIR, 'plot-studio-summary-office-narrow.png');
const SHOT_TILE_NOTICE = join(SHOT_DIR, 'plot-studio-tile-notice.png');
// Plot P1 is centred here, a spot inside the zone that has real buildings under it.
const CENTRE = [100.5635, 13.7295];
// The map opens on the centroid of the ย.10-7 outline, read from the same file the app draws it from.
const ZONE = JSON.parse(readFileSync(join(ROOT, 'src', 'rules', 'data', 'zone-y10-7.geo.json'), 'utf8')).geometry.coordinates[0].slice(0, -1);
const START_CENTRE = (() => {
  const [ox, oy] = ZONE[0];
  let twiceArea = 0;
  let cx = 0;
  let cy = 0;
  ZONE.forEach(([x0, y0], i) => {
    const [x1, y1] = ZONE[(i + 1) % ZONE.length];
    const cross = (x0 - ox) * (y1 - oy) - (x1 - ox) * (y0 - oy);
    twiceArea += cross;
    cx += (x0 - ox + (x1 - ox)) * cross;
    cy += (y0 - oy + (y1 - oy)) * cross;
  });
  return [ox + cx / (3 * twiceArea), oy + cy / (3 * twiceArea)];
})();
const LOAD_TIMEOUT_MS = 120_000; // the live tile server is sometimes slow; the whole zone at the start view needs more tiles than a close-up

const failures = [];
const consoleErrors = [];
// Any 401 or 403 from the app or its tiles would mean a sign-in or access wall (AC-01).
const accessRefusals = [];
const check = (ok, message) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
};

// A step that depends on live map tiles reports SKIP with a warning when they do not arrive in time. Only wrong behaviour fails.
const skipped = [];
const skip = (message) => {
  console.warn(`SKIP ${message}`);
  skipped.push(message);
};

// The app redraws on the next animation frame, and map state follows the camera, so a value read right after an action can
// still be the old one. This reads again every 100 ms until `ok(value)` holds or the timeout passes, and returns the last
// value read, so the check that follows reports what the page really showed.
async function eventually(read, ok = Boolean, timeoutMs = 10_000) {
  const end = Date.now() + timeoutMs;
  let value = await read();
  while (!ok(value) && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    value = await read();
  }
  return value;
}

// Console errors a step provokes on purpose. Each entry allows one kind of message, and counts how often it was seen.
const expectedConsoleErrors = [];
function expectConsoleError(matches) {
  const entry = { matches, hits: 0 };
  expectedConsoleErrors.push(entry);
  return entry;
}

// Plot P1: 40 m wide, 50 m deep, centred on the map centre, on the WGS84 ellipsoid.
function metresToLngLat([x, y]) {
  const a = 6378137;
  const e2 = 0.00669437999014;
  const lat0 = (CENTRE[1] * Math.PI) / 180;
  const s = Math.sin(lat0);
  const w = Math.sqrt(1 - e2 * s * s);
  const M = (a * (1 - e2)) / (w * w * w);
  const N = a / w;
  return [CENTRE[0] + (x / (N * Math.cos(lat0))) * (180 / Math.PI), CENTRE[1] + (y / M) * (180 / Math.PI)];
}
const P1 = [[-20, -25], [20, -25], [20, 25], [-20, 25]].map(metresToLngLat);

async function startPreview() {
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) throw new Error('dist/ is missing: run `npm run build` first');
  const server = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  server.stdout.on('data', (d) => (output += d));
  server.stderr.on('data', (d) => (output += d));
  const exited = new Promise((_, reject) => server.on('exit', (code) => reject(new Error(`vite preview exited with ${code}: ${output}`))));
  const ready = (async () => {
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(BASE)).ok) return;
      } catch {
        // not up yet
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`vite preview did not start: ${output}`);
  })();
  await Promise.race([ready, exited]);
  exited.catch(() => {});
  return server;
}

// Chrome's own network stack is intermittently very slow against the live tile server on some connections (a single tile body
// can take 10 to 20 seconds), which leaves the map "loading" for minutes. Fetching the tiles from Node instead is as fast as
// curl, and keeping the answers for the whole run means the later pages in this check do not download the zone again.
// The responses are the server's own, unchanged, so the app is still exercised against the real OpenFreeMap tiles.
const tileCache = new Map();
async function serveFromNode(route) {
  const url = route.request().url();
  let entry = tileCache.get(url);
  if (!entry) {
    try {
      const response = await route.fetch({ timeout: 60_000 });
      const { 'content-encoding': _encoding, 'content-length': _length, ...headers } = response.headers();
      entry = { status: response.status(), headers, body: await response.body() };
    } catch {
      await route.continue();
      return;
    }
    if (entry.status === 200) tileCache.set(url, entry);
  }
  await route.fulfill(entry);
}

// Closing a plot now suggests a road edge from the live map. A setup step that chooses edge N with a dispatched toggleRoadEdge
// would then only confirm the suggestion (AC-104) and leave the road row in the suggested state its later steps do not expect,
// so a dispatched toggle on an edge that is already the suggested one does nothing here (typing its width confirms it). Real
// mouse clicks do not go through this.
async function keepSuggestedEdges(page) {
  await page.evaluate(() => {
    const hook = window.__plotStudio;
    const original = hook.dispatch;
    hook.dispatch = (action) => {
      if (action.type === 'toggleRoadEdge' && hook.roads().some((r) => r.suggested && r.edgeIndex === action.index)) return;
      original(action);
    };
  });
}

// `fragment` is the part of the address after the query, for opening a shared link ('' or '#v=1&...').
// `waitForMap: false` returns as soon as the app is up, for a check that must act while the first camera move is still running.
async function openApp(browser, viewport, fragment = '', { waitForMap = true } = {}) {
  const context = await browser.newContext({ viewport });
  await context.route(/^https:\/\/tiles\.openfreemap\.org\//, serveFromNode);
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const url = m.location().url ?? '';
    const expected = expectedConsoleErrors.find((entry) => entry.matches(m.text(), url));
    if (expected) expected.hits++;
    else consoleErrors.push(`${m.text()} ${url}`);
  });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.status() === 401 || r.status() === 403) accessRefusals.push(`${r.status()} ${r.url()}`);
  });
  await page.goto(`${BASE}?test${fragment}`);
  await page.waitForFunction(() => window.__plotStudio, null, { timeout: 30_000 });
  await keepSuggestedEdges(page);
  // The live tile server is occasionally slow to answer; one reload is allowed before giving up.
  const mapLoaded = () => page.waitForFunction(() => window.__plotStudio.map.loaded(), null, { timeout: LOAD_TIMEOUT_MS, polling: 500 });
  if (!waitForMap) return page;
  try {
    await mapLoaded();
  } catch {
    console.log('map did not finish loading; reloading once');
    await page.reload();
    await page.waitForFunction(() => window.__plotStudio, null, { timeout: 30_000 });
    await keepSuggestedEdges(page);
    await mapLoaded();
  }
  return page;
}

const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const map = window.__plotStudio.map;
        const timer = setTimeout(resolve, 30_000);
        map.once('idle', () => {
          clearTimeout(timer);
          resolve();
        });
        map.triggerRepaint();
      }),
  );

// Counts real buildings that touch the plot ring: `source` straight from the loaded tiles, `rendered` as the building layer
// still draws them. The ring is plain longitude/latitude, which is accurate enough at plot scale for a touch test.
const buildingsTouching = (page, ring) =>
  page.evaluate(
    ({ ring }) => {
      const { map } = window.__plotStudio;
      const id = ['building-3d', 'buildings-3d'].find((layerId) => map.getLayer(layerId));
      if (!id) return { layer: null, source: 0, rendered: 0 };
      const { source, sourceLayer } = map.getLayer(id);
      const inside = (p, poly) => {
        let hit = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const [xi, yi] = poly[i];
          const [xj, yj] = poly[j];
          if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
        }
        return hit;
      };
      const cross = (a, b, c, d) => {
        const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
        return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
      };
      const ringsOf = (g) => (g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : []);
      const touches = (feature) =>
        ringsOf(feature.geometry).some((other) => {
          if (other.some((p) => inside(p, ring)) || ring.some((p) => inside(p, other))) return true;
          for (let i = 0; i < other.length - 1; i++)
            for (let j = 0; j < ring.length; j++) if (cross(other[i], other[i + 1], ring[j], ring[(j + 1) % ring.length])) return true;
          return false;
        });
      return {
        layer: id,
        source: map.querySourceFeatures(source, { sourceLayer }).filter(touches).length,
        rendered: map.queryRenderedFeatures({ layers: [id] }).filter(touches).length,
      };
    },
    { ring },
  );

const panelText = (page) => page.locator('#panel').innerText();

// Screen box around a plot ring, in page pixels.
const plotScreenBox = async (page, ring) => {
  const box = await page.locator('#map').boundingBox();
  const points = await page.evaluate((r) => r.map((p) => window.__plotStudio.map.project(p)), ring);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return {
    x: Math.max(0, box.x + Math.min(...xs) - 10),
    y: Math.max(0, box.y + Math.min(...ys) - 10),
    width: Math.max(...xs) - Math.min(...xs) + 20,
    height: Math.max(...ys) - Math.min(...ys) + 20,
  };
};

// Pixels that are teal (the colour of a passing design): red low, green and blue both high and close together.
const tealPixels = async (page, clip) => {
  const shot = await page.screenshot({ clip });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = new OffscreenCanvas(img.width, img.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, img.width, img.height);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      if (r < 90 && g > 100 && b > 100 && Math.abs(g - b) < 40) n++;
    }
    return n;
  }, shot.toString('base64'));
};

// The map camera, read from the live map, so pan, zoom and orbit can be checked as changes.
const camera = (page) =>
  page.evaluate(() => {
    const map = window.__plotStudio.map;
    const c = map.getCenter();
    return { lng: c.lng, lat: c.lat, zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
  });

// The camera eases to the plot when it closes and when its road is accepted. Wait until it has stopped moving, so that
// screen positions read afterwards are the ones the user sees. The pause lets an ease that has just been asked for begin.
const cameraSettled = async (page) => {
  await page.waitForTimeout(250);
  let calm = 0;
  for (let i = 0; i < 150 && calm < 3; i++) {
    const moving = await page.evaluate(() => window.__plotStudio.map.isMoving());
    calm = moving ? 0 : calm + 1;
    await page.waitForTimeout(100);
  }
  if (calm < 3) throw new Error('the camera did not stop moving');
};

// How many of the zone's outline points are inside the map view.
const zonePointsInView = (page) =>
  page.evaluate((zone) => {
    const { map } = window.__plotStudio;
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    return zone.filter((p) => {
      const q = map.project(p);
      return q.x >= 0 && q.x <= w && q.y >= 0 && q.y <= h;
    }).length;
  }, ZONE);

// Panel states the map check does not reach: each one is a different message or card the user can see (AC-05 to AC-07,
// AC-11, AC-21, AC-25, AC-31, AC-32). Runs in its own page so the earlier plot state does not carry over.
async function checkPanelStates(browser) {
  const page = await openApp(browser, { width: 1440, height: 900 });
  const dispatchAll = (actions) => page.evaluate((list) => list.forEach((a) => window.__plotStudio.dispatch(a)), actions);
  const drawAndClose = (points) =>
    dispatchAll([...points.map((point) => ({ type: 'addVertex', point })), { type: 'closePlot' }]);
  const roadOn = (index, width) =>
    dispatchAll([
      { type: 'toggleRoadEdge', index },
      { type: 'setRoadWidthText', edgeIndex: index, text: String(width) },
    ]);
  const clear = () => dispatchAll([{ type: 'clearPlot' }]);
  const waitForPanel = (text) =>
    page.waitForFunction((t) => document.querySelector('#panel')?.innerText.replace(/\u00a0/g, ' ').includes(t), text, { timeout: 10_000 });
  const count = (selector) => page.locator(selector).count();

  // AC-05: edges that cross are refused, with the message and no designs.
  await drawAndClose(metresLngLatRing([[-20, -25], [20, 25], [20, -25], [-20, 25]]));
  await waitForPanel('must not cross');
  let text = await panelText(page);
  check(text.includes('This plot cannot be used') && /must not cross/.test(text), 'a plot whose edges cross shows the message and no designs (AC-05)');
  check((await count('.design')) === 0, 'no design card is shown for a plot whose edges cross (AC-05)');

  // AC-06: under 100 m2 is refused and the message states the minimum.
  await clear();
  await drawAndClose(metresLngLatRing([[-4, -5], [4, -5], [4, 5], [-4, 5]]));
  await waitForPanel('at least 100 m');
  check(/at least 100\s*m/.test(await panelText(page)), 'an 80 m2 plot is refused with the 100 m2 minimum (AC-06)');

  // AC-07: a plot outside the zone is warned about, and its results are still shown.
  await clear();
  await drawAndClose(P1.map(([lng, lat]) => [lng + 0.01, lat]));
  await roadOn(0, 12);
  await page.waitForSelector('.design', { timeout: 10_000 });
  text = await panelText(page);
  check(/outside zone/.test(text) && (await count('.design')) === 2, 'a plot outside the zone shows a warning and still gets both designs (AC-07)');

  // AC-11: two road edges, each with its own width input.
  await clear();
  await drawAndClose(P1);
  await roadOn(0, 4);
  await roadOn(1, 16);
  await page.waitForSelector('.road-row', { timeout: 10_000 });
  await page.waitForFunction(() => document.querySelectorAll('.road-row input[type="text"]').length === 2, null, { timeout: 10_000 });
  check((await count('.road-row')) === 2, 'two road edges each show a width input (AC-11)');

  // AC-21 and AC-31: every rule shows its limit and source; every checklist line shows values and a pass or fail badge.
  await page.waitForSelector('.rule', { timeout: 10_000 });
  const rules = page.locator('.rule');
  const ruleCount = await rules.count();
  // The limit and source sit inside closed <details>, where innerText is empty, so they are read with textContent.
  const limits = await page.locator('.rule-limit').evaluateAll((els) => els.map((el) => el.textContent));
  const sources = await page.locator('.rule-source').evaluateAll((els) => els.map((el) => el.textContent));
  check(ruleCount >= 8 && limits.length === ruleCount && sources.length === ruleCount && [...limits, ...sources].every((t) => t.trim().length > 0),
    `each of ${ruleCount} rules has a limit and a source (AC-21)`);

  // AC-98: each row has a title, a value and a plain sentence; the legal text is behind a "Details" disclosure that starts closed.
  const detailsState = await page.locator('.rule .rule-details').evaluateAll((els) => els.map((el) => ({ open: el.open, summary: el.querySelector('summary')?.textContent ?? '', inRow: el.closest('.rule') !== null })));
  const plains = await page.locator('.rule .rule-plain').evaluateAll((els) => els.map((el) => el.textContent));
  check(detailsState.length === ruleCount && detailsState.every((d) => d.inRow && !d.open && d.summary.startsWith('Details')), `each of ${ruleCount} rules has a closed "Details" disclosure (AC-98)`);
  check(plains.length === ruleCount && plains.every((t) => /^[A-Z].*\.$/.test(t.trim())), `each of ${ruleCount} rules has a plain sentence (AC-98)`);
  // Opening one disclosure shows the legal limit and the source document; the keyboard (Enter on the summary) does the same as a click.
  const firstSummary = page.locator('.rule .rule-details summary').first();
  await firstSummary.focus();
  await page.keyboard.press('Enter');
  check(await page.locator('.rule .rule-details').first().evaluate((el) => el.open && el.querySelector('.rule-limit').getBoundingClientRect().height > 0), 'Enter on a Details summary opens the limit text and source (AC-98)');
  check((await firstSummary.boundingBox()).height >= 44, 'a Details summary is at least 44 px tall (AC-98)');
  await page.keyboard.press('Enter');

  // AC-99: the open-space row names each design's own requirement and the rule it comes from.
  const openSpace = await page.locator('.rule:has(.rule-name:text-is("Open space (at full floor area)")) .rule-plain').textContent();
  check(/^Design A needs [\d,]+\s?m², Design B needs [\d,]+\s?m² \(the larger of 30% of the plot and 4% of the floor area\)\.$/.test(openSpace.replace(/\u00a0/g, ' ')), `the open-space row names both designs ("${openSpace.replace(/\u00a0/g, ' ')}") (AC-99)`);
  const checkCount = await count('.check');
  const badges = await page.locator('.check .badge').allInnerTexts();
  const values = await page.locator('.check-values').allInnerTexts();
  check(
    checkCount > 0 && badges.length === checkCount && badges.every((b) => b === 'Pass' || b === 'Fail') && values.every((v) => /Required .+\. Achieved .+\./.test(v)),
    `each of ${checkCount} checklist lines shows required and achieved values with a pass or fail badge (AC-31)`,
  );

  // AC-32: each floor table's rows add up to its total, as displayed. The tables sit in closed <details>, so the text is
  // read with textContent (innerText is empty for unrendered content) and must be a real number, not an empty string.
  const tables = page.locator('.floors');
  check((await tables.count()) === 2, 'each design shows a floor table (AC-32)');
  const toNumber = (t) => {
    const digits = t.replace(/[^\d]/g, '');
    if (digits === '') throw new Error(`no number in floor table text "${t}"`);
    return Number(digits);
  };
  for (let i = 0; i < (await tables.count()); i++) {
    const table = tables.nth(i);
    const rows = (await table.locator('tbody td.right').allTextContents()).map(toNumber);
    const total = toNumber(await table.locator('tfoot td.right').textContent());
    const sum = rows.reduce((a, b) => a + b, 0);
    check(rows.length > 0 && rows.every((r) => r > 0) && sum === total && total > 1000, `floor areas in design ${i + 1} (${rows.length} floors) add up to the displayed total of ${total} m² (AC-32)`);
  }

  // AC-25: a plot whose inset is empty for Design B shows "No buildable area" on that card.
  await clear();
  await drawAndClose(metresLngLatRing([[-5, -10], [5, -10], [5, 10], [-5, 10]]));
  await roadOn(0, 12);
  await waitForPanel('No buildable area');
  check(/No buildable area/.test(await panelText(page)), 'an unbuildable regime shows "No buildable area" (AC-25)');
  check((await count('.design .callout.warning')) >= 1, 'the unbuildable design card carries the same notice (AC-25)');

  // A failing design says why in one line under the tabs: a 6 m road is too narrow for the tower.
  await clear();
  await drawAndClose(P1);
  await roadOn(0, 6);
  await waitForPanel('Design B fails');
  text = await panelText(page);
  check(/Design B fails: the road is 6\s*m wide; a tower needs at least 10\s*m/.test(text), 'a narrow road gives the verdict "Design B fails: the road is 6 m wide; a tower needs at least 10 m"');

  // A plot too small for any 400 m2 floor says so in the verdict and on the card (both designs on 20 m by 20 m).
  await clear();
  await drawAndClose(metresLngLatRing([[-10, -10], [10, -10], [10, 10], [-10, 10]]));
  await roadOn(0, 12);
  await waitForPanel('Too small for a condo floor');
  text = await panelText(page);
  check(/Design A: Too small for a condo floor \(400\s*m² minimum\)/.test(text), 'a tiny plot shows "Too small for a condo floor (400 m² minimum)" in the verdict');
  check(/Too small for a condo floor/.test(await page.locator('#design-panel-A').innerText()), 'the selected design card shows the too-small notice');
  // Only Design B is too small on 30 m by 30 m; A passes.
  await clear();
  await drawAndClose(metresLngLatRing([[-15, -15], [15, -15], [15, 15], [-15, 15]]));
  await roadOn(0, 12);
  await waitForPanel('Design A passes every check');
  await page.click('[data-action="show-B"]');
  await page.waitForFunction(() => document.querySelector('#design-panel-B')?.hidden === false, null, { timeout: 5_000 });
  check(/Design B: Too small for a condo floor/.test(await panelText(page)) && /Too small for a condo floor/.test(await page.locator('#design-panel-B').innerText()), 'on 30 m by 30 m only Design B is too small, and its card says so');

  await page.context().close();
}

// AC-60 to AC-65 against the live map: a plot drawn along a mapped road gets a suggested edge with an empty width box. The road
// is read from the tiles the map has loaded, so the plot follows whatever the live data holds; if no usable road line arrives in
// time the step is skipped with a warning. A suggestion on the wrong edge, or none while the road is loaded, is a failure.
async function checkRoadSuggestion(browser) {
  const page = await openApp(browser, { width: 1440, height: 900 });
  const CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service'];
  await page.evaluate(({ centre }) => window.__plotStudio.map.jumpTo({ center: centre, zoom: 17 }), { centre: CENTRE });
  await settle(page);
  // A 40 m by 30 m plot with its first edge 8 m from the road's centreline, parallel to it, on the road segment nearest the map centre.
  const findPlot = () =>
    page.evaluate(
      ({ centre, classes }) => {
        const { map } = window.__plotStudio;
        const kx = 111320 * Math.cos((centre[1] * Math.PI) / 180);
        const ky = 110574;
        const lines = [];
        for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' })) {
          if (!classes.includes(f.properties?.class) || f.properties?.brunnel === 'tunnel') continue;
          if (f.geometry.type === 'LineString') lines.push(f.geometry.coordinates);
          else if (f.geometry.type === 'MultiLineString') lines.push(...f.geometry.coordinates);
        }
        let best = null;
        for (const line of lines) {
          for (let i = 0; i + 1 < line.length; i++) {
            const dx = (line[i + 1][0] - line[i][0]) * kx;
            const dy = (line[i + 1][1] - line[i][1]) * ky;
            const length = Math.hypot(dx, dy);
            const mx = ((line[i][0] + line[i + 1][0]) / 2 - centre[0]) * kx;
            const my = ((line[i][1] + line[i + 1][1]) / 2 - centre[1]) * ky;
            const away = Math.hypot(mx, my);
            if (length < 50 || away > 400 || (best && away >= best.away)) continue;
            best = { away, mx, my, ux: dx / length, uy: dy / length };
          }
        }
        if (!best) return null;
        // Along the road by 20 m each way, from 8 m to 38 m to its left.
        const corner = (along, across) => [
          centre[0] + (best.mx + best.ux * along - best.uy * across) / kx,
          centre[1] + (best.my + best.uy * along + best.ux * across) / ky,
        ];
        return { points: [corner(-20, 8), corner(20, 8), corner(20, 38), corner(-20, 38)] };
      },
      { centre: CENTRE, classes: CLASSES },
    );
  const found = await eventually(findPlot, Boolean, 30_000);
  if (!found) {
    skip('AC-60: no road line of 50 m or more came from the map tiles in time, so the road-edge suggestion was not checked');
    await page.context().close();
    return;
  }
  const close = () =>
    page.evaluate(
      ({ points }) => {
        const { dispatch } = window.__plotStudio;
        for (const point of points) dispatch({ type: 'addVertex', point });
        dispatch({ type: 'closePlot' });
      },
      found,
    );
  const roads = () => page.evaluate(() => window.__plotStudio.roads());

  await close();
  const suggested = await roads();
  // Edges 0 and 2 both run along the road; the nearer one, edge 0, wins unless another mapped road is nearer to edge 2.
  check(
    suggested.length === 1 && suggested[0].suggested === true && (suggested[0].edgeIndex === 0 || suggested[0].edgeIndex === 2),
    `a plot drawn along a mapped road gets a suggested road edge on a side that runs along it (${JSON.stringify(suggested)}) (AC-60)`,
  );
  await page.waitForFunction(() => /Suggested road edge/.test(document.querySelector('#panel')?.innerText ?? ''), null, { timeout: 10_000 });
  check(await page.locator('.road-row .tag.suggested').isVisible(), 'the road row carries the "Suggested" label (AC-60)');
  check((await page.locator('.road-row input[type="text"]').inputValue()) === '' && suggested[0].widthM === null, 'the suggested edge has an empty width box (AC-61, AC-64)');
  check((await page.locator('.design').count()) === 0, 'no designs are shown until a width is typed on the suggested edge (AC-61)');

  // AC-65: dragging a corner neither moves nor adds a suggestion.
  await page.evaluate(({ point }) => window.__plotStudio.dispatch({ type: 'moveVertex', index: 3, point: [point[0] + 1e-6, point[1]] }), { point: found.points[3] });
  check(JSON.stringify(await roads()) === JSON.stringify(suggested), 'dragging a corner keeps the suggestion as it was (AC-65)');

  // AC-104: clicking the suggested edge on the map confirms it. The label goes, the road row stays, and the width box stays empty.
  await cameraSettled(page);
  const suggestedEdge = suggested[0].edgeIndex;
  const edgeMiddle = await page.evaluate((index) => {
    const { map, vertices } = window.__plotStudio;
    const ring = vertices();
    const [a, b] = [ring[index], ring[(index + 1) % ring.length]];
    const p = map.project([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    return [p.x, p.y];
  }, suggestedEdge);
  const mapBox = await page.locator('#map').boundingBox();
  await page.mouse.move(mapBox.x + edgeMiddle[0], mapBox.y + edgeMiddle[1]);
  await page.waitForTimeout(300);
  await page.mouse.click(mapBox.x + edgeMiddle[0], mapBox.y + edgeMiddle[1]);
  await page.waitForFunction(() => window.__plotStudio.roads().every((r) => !r.suggested), null, { timeout: 5_000 }).catch(() => {});
  const kept = await roads();
  check(
    kept.length === 1 && kept[0].edgeIndex === suggestedEdge && kept[0].suggested === false && kept[0].widthM === null,
    `clicking the suggested edge keeps it as a road without its label and with no width (${JSON.stringify(kept)}) (AC-104)`,
  );
  check(!(await page.locator('.road-row .tag.suggested').isVisible()) && (await page.locator('.road-row').count()) === 1, 'the "Suggested" label is gone and the road row is still there after the click (AC-104)');
  check((await page.locator('.road-row input[type="text"]').inputValue()) === '' && (await page.locator('.design').count()) === 0, 'the road-width box stays empty and no designs appear until a width is typed (AC-104)');

  // Typing the width confirms it: the label goes, and the designs appear.
  await page.fill('.road-row input[type="text"]', '12');
  await page.waitForSelector('.design', { state: 'attached', timeout: 10_000 });
  const confirmed = await roads();
  check(confirmed.length === 1 && confirmed[0].suggested === false && confirmed[0].widthM === 12, 'typing the width confirms the suggested edge and shows the designs (AC-61)');
  check(!(await page.locator('.road-row .tag.suggested').isVisible()), 'the "Suggested" label is gone once the width is typed (AC-62)');

  // AC-62: choosing a different edge replaces an unconfirmed suggestion.
  await page.evaluate(() => window.__plotStudio.dispatch({ type: 'clearPlot' }));
  await close();
  const again = await roads();
  const other = again[0]?.edgeIndex === 1 ? 3 : 1;
  await page.evaluate((index) => window.__plotStudio.dispatch({ type: 'toggleRoadEdge', index }), other);
  const replaced = await roads();
  check(again.length === 1 && replaced.length === 1 && replaced[0].edgeIndex === other && replaced[0].suggested === false, 'choosing another edge replaces the suggestion and drops its label (AC-62)');

  // AC-104: the road row's Remove control still removes a suggested edge in one step.
  await page.evaluate(() => window.__plotStudio.dispatch({ type: 'clearPlot' }));
  await close();
  const proposed = await roads();
  check(proposed.length === 1 && proposed[0].suggested === true, 'a plot closed again gets a suggested edge to remove (AC-60)');
  await page.click('.road-row [data-action="remove-road"]');
  await page.waitForFunction(() => window.__plotStudio.roads().length === 0, null, { timeout: 5_000 }).catch(() => {});
  check((await roads()).length === 0 && (await page.locator('.road-row').count()) === 0, 'the Remove control removes a suggested road edge (AC-104)');
  await page.context().close();
}

// AC-70 and AC-93 against the live map: the three examples are offered by label, and each one, once loaded, sits on land that no
// mapped road or building covers, beside a street its road edge faces. The page reads the tiles the map has loaded, so if the
// area's tiles do not arrive in time (or the map is still without road lines) the example's site check is skipped with a warning.
// Only a real crossing, overlap or edge that faces no street fails.
const EXAMPLE_LABELS = [
  ['regular', 'Regular plot'],
  ['corner', 'Corner plot'],
  ['narrow', 'Narrow road'],
];
const NO_ROAD_LINES = /^No road lines were available/;
async function checkExampleSites(browser) {
  let page;
  try {
    page = await openApp(browser, { width: 1440, height: 900 });
  } catch (error) {
    if (error?.name !== 'TimeoutError') throw error;
    skip('AC-93: the map tiles did not load in time, so no example site was checked against the map');
    return;
  }
  const buttons = await page.locator('[data-action="example"]').allInnerTexts();
  check(JSON.stringify(buttons) === JSON.stringify(EXAMPLE_LABELS.map(([, label]) => label)), `the examples control offers "Regular plot", "Corner plot" and "Narrow road" (${JSON.stringify(buttons)}) (AC-70)`);
  for (const [id, label] of EXAMPLE_LABELS) {
    await page.locator(`[data-example="${id}"]`).click();
    await page.waitForFunction(() => !/Draw your plot/.test(document.querySelector('#panel')?.innerText ?? ''), null, { timeout: 10_000 });
    check(/Road width/.test(await panelText(page)), `${label} loads as a closed plot with its road widths (AC-71)`);
    await cameraSettled(page);
    // AC-71: the camera is framed on the loaded plot, so every corner projects inside the map view once it stops moving.
    const corners = await eventually(
      () =>
        page.evaluate(() => {
          const { map, vertices } = window.__plotStudio;
          const { clientWidth: width, clientHeight: height } = map.getContainer();
          const points = vertices().map((p) => map.project(p));
          return { width, height, moving: map.isMoving(), points: points.map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) })) };
        }),
      (r) => !r.moving && r.points.length >= 3 && r.points.every((p) => p.x >= 0 && p.x <= r.width && p.y >= 0 && p.y <= r.height),
      10_000,
    );
    check(
      !corners.moving && corners.points.length >= 3 && corners.points.every((p) => p.x >= 0 && p.x <= corners.width && p.y >= 0 && p.y <= corners.height),
      `the camera frames the ${label} example: its corners ${JSON.stringify(corners.points)} are all inside the ${corners.width} x ${corners.height} map view (AC-71)`,
    );
    await settle(page);
    const loaded = await eventually(() => page.evaluate(() => window.__plotStudio.map.loaded()), Boolean, 30_000);
    const problems = await eventually(
      () => page.evaluate((exampleId) => window.__plotStudio.exampleSiteProblems(exampleId), id),
      (list) => !(list.length === 1 && NO_ROAD_LINES.test(list[0])),
      loaded ? 20_000 : 45_000,
    );
    const shot = join(SHOT_DIR, `plot-studio-example-${id}.png`);
    await page.screenshot({ path: shot });
    console.log(`screenshot: ${shot}`);
    if (problems.length === 1 && NO_ROAD_LINES.test(problems[0])) {
      skip(`AC-93: no road lines came from the map tiles in time, so the ${label} site was not checked`);
      continue;
    }
    check(problems.length === 0, `${label} sits on open land beside a mapped street${problems.length ? `: ${problems.join(' ')}` : ''} (AC-93)`);
  }
  await page.context().close();
}

// AC-94 to AC-97: the "What you can build" summary opens the results. On the "Regular plot" example at 1440 x 900 its heading and
// the Floor area row are inside the panel without scrolling; the headline is 8 x the plot area; on "Narrow road" Design B fails
// with its reason; and it follows a road width typed in the box, which keeps keyboard focus.
async function checkResultsSummary(browser) {
  const page = await openApp(browser, { width: 1440, height: 900 });
  const loadExample = async (id) => {
    await page.locator(`[data-example="${id}"]`).click();
    await page.waitForSelector('.summary', { state: 'attached', timeout: 10_000 });
  };
  const resultRow = (name) => page.locator('.summary-table tbody tr').filter({ has: page.locator(`th:text-is("${name}")`) });
  const toNumber = (text) => Number(text.replace(/[^\d.]/g, ''));

  await loadExample('regular');
  const inside = (box, panel) => box !== null && panel !== null && box.y >= panel.y && box.y + box.height <= panel.y + panel.height && box.x >= panel.x && box.x + box.width <= panel.x + panel.width;
  const panelBox = await page.locator('#panel').boundingBox();
  const headingBox = await page.locator('#summary-heading').boundingBox();
  const rowBox = await resultRow('Floor area').boundingBox();
  const scrollTop = await page.evaluate(() => document.getElementById('panel').scrollTop);
  check(scrollTop === 0 && (await page.locator('#summary-heading').innerText()) === 'What you can build', 'the panel opens at the top with the "What you can build" heading (AC-96)');
  check(inside(headingBox, panelBox), `the "What you can build" heading is inside the visible panel at 1440 x 900 without scrolling (heading ${headingBox && Math.round(headingBox.y)}-${headingBox && Math.round(headingBox.y + headingBox.height)}, panel ${panelBox && Math.round(panelBox.y)}-${panelBox && Math.round(panelBox.y + panelBox.height)}) (AC-96)`);
  check(inside(rowBox, panelBox), `the Floor area row is inside the visible panel at 1440 x 900 without scrolling (row ${rowBox && Math.round(rowBox.y)}-${rowBox && Math.round(rowBox.y + rowBox.height)}, panel ${panelBox && Math.round(panelBox.y)}-${panelBox && Math.round(panelBox.y + panelBox.height)}) (AC-96)`);
  const first = await page.locator('#panel .results > :first-child').getAttribute('aria-labelledby');
  check(first === 'summary-heading', 'the summary is the first thing in the results, above the concept designs (AC-94)');

  // AC-94: "Up to {binding limit} of floor area on this plot". A condominium has no cap, so the limit is 8 x the plot area and no reason line shows.
  const headline = (await page.locator('.summary-headline').innerText()).replace(/\s/g, ' ');
  const plotArea = toNumber((await page.locator('.facts dd').first().innerText()).split('\n')[0].replace(/m²/, ''));
  const allowed = toNumber(headline.replace(/^Up to /, '').replace(/ m².*$/, ''));
  check(/^Up to [\d,]+ m² of floor area on this plot$/.test(headline) && Math.abs(allowed - 8 * plotArea) <= 8, `the headline reads "${headline}", the floor area ratio limit of 8 x the ${plotArea} m² plot (AC-94)`);
  check((await page.locator('.summary-limit-reason').count()) === 0, 'a condominium on the Regular plot has no limit reason line (AC-94)');

  // AC-95: the table's columns, rows, and the share of the limit.
  const columns = await page.locator('.summary-table thead th').allInnerTexts();
  check(JSON.stringify(columns.slice(1)) === JSON.stringify(['Design A', 'Design B']), `the summary table has Design A and Design B columns (${JSON.stringify(columns)}) (AC-95)`);
  const rowNames = await page.locator('.summary-table tbody th').allInnerTexts();
  check(JSON.stringify(rowNames) === JSON.stringify(['Floor area', 'Floors', 'Height', 'Footprint', 'Result']), `the rows are Floor area, Floors, Height, Footprint and Result (${JSON.stringify(rowNames)}) (AC-95)`);
  const shares = await resultRow('Floor area').locator('.summary-share').allInnerTexts();
  const cardAreas = await page.locator('.design .facts dd.num').evaluateAll((els) => els.filter((el, i) => i % 4 === 0).map((el) => el.textContent));
  check(shares.length === 2 && shares.every((t) => /^\d+% of the limit$/.test(t)), `each design's floor area shows its share of the limit (${JSON.stringify(shares)}) (AC-95)`);
  const tableAreas = await resultRow('Floor area').locator('.summary-value').allInnerTexts();
  check(cardAreas.length === 2 && tableAreas.every((t, i) => t === cardAreas[i]), `the table's floor areas ${JSON.stringify(tableAreas)} match the design cards ${JSON.stringify(cardAreas)} (AC-95)`);
  const percentOk = tableAreas.every((t, i) => Math.abs(Number(shares[i].match(/^\d+/)[0]) - Math.round((toNumber(t) / allowed) * 100)) <= 1);
  check(percentOk, `each share is the design's floor area over the allowed ${allowed} m², rounded (AC-95)`);
  const regularResult = await resultRow('Result').locator('td').allInnerTexts();
  check(regularResult.length === 2 && regularResult.every((t) => /^(Pass|Fail)/.test(t)), `the Result row reads Pass or Fail for both designs (${JSON.stringify(regularResult)}) (AC-95)`);
  await page.screenshot({ path: SHOT_SUMMARY });
  console.log(`screenshot: ${SHOT_SUMMARY}`);

  // AC-97: a width typed in the road box updates the summary and the box keeps focus. 7 m is too narrow for the tower.
  const road = page.locator('.road-row input[type="text"]').first();
  await road.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('7');
  const typed = await eventually(() => resultRow('Result').locator('td').nth(1).innerText(), (t) => /^Fail/.test(t), 5_000);
  const stillFocused = await page.evaluate(() => document.activeElement?.matches('.road-row input[type="text"]') === true && document.activeElement.value === '7');
  check(/^Fail/.test(typed) && /road is 7\s*m wide/i.test(typed), `typing 7 in the road width box turns Design B to Fail with its reason in the summary (${JSON.stringify(typed)}) (AC-97)`);
  check(stillFocused, 'the road width box keeps keyboard focus while the summary updates (AC-97)');

  // AC-97: switching the building type updates the table without a reload.
  const before = await resultRow('Floor area').innerText();
  await page.locator('label.choice', { hasText: 'Office' }).click();
  const after = await eventually(() => resultRow('Floor area').innerText(), (t) => t !== before, 5_000);
  check(after !== before && (await page.locator('.summary-headline').count()) === 1, 'changing the building type updates the summary table in place (AC-97)');

  // AC-100: switching the design keeps each tab's short label, and the card under it keeps the full design name.
  const TAB_TEXT = { A: 'A · Mid-rise slab', B: 'B · Tower' };
  const tabsAndCard = (regime) =>
    page.evaluate(
      (r) => ({
        tabs: [...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent),
        selected: document.querySelector('[role="tab"][aria-selected="true"]')?.textContent ?? '',
        heading: document.querySelector(`#design-panel-${r} h3`)?.textContent ?? '',
        shown: document.querySelector(`#design-panel-${r}`)?.hidden === false,
      }),
      regime,
    );
  for (const regime of ['A', 'B']) {
    await page.click(`[data-action="show-${regime}"]`);
    const state = await eventually(() => tabsAndCard(regime), (s) => s.shown && s.selected === TAB_TEXT[regime], 5_000);
    check(
      JSON.stringify(state.tabs) === JSON.stringify(['A · Mid-rise slab', 'B · Tower']) && state.selected === TAB_TEXT[regime],
      `showing Design ${regime} keeps the tab labels ${JSON.stringify(state.tabs)} and selects "${state.selected}" (AC-100)`,
    );
    check(new RegExp(`^Design ${regime}: `).test(state.heading), `the card shown for Design ${regime} is headed "${state.heading}", the full design name (AC-100)`);
  }

  // AC-95: "Narrow road" (a 7 m road) shows Fail with the access reason for Design B, and Design A still passes.
  await loadExample('narrow');
  const narrow = await eventually(() => resultRow('Result').locator('td').allInnerTexts(), (t) => t.length === 2 && /^Fail/.test(t[1]), 5_000);
  check(/^Pass/.test(narrow[0]) && /^Fail/.test(narrow[1]) && /road is 7\s*m wide; a tower needs at least 10\s*m/i.test(narrow[1]), `on Narrow road the Design B column shows Fail with its reason (${JSON.stringify(narrow)}) (AC-95)`);

  check(/road is 7 m wide; a tower needs at least 10 m/.test(narrow[1]), 'the number and its unit are kept together with a non-breaking space, so "10 m" never wraps');

  // AC-107: the design card for a design with no floors shows an en dash, as the summary table does, not 0 m² or 0 m.
  await loadExample('corner');
  const cornerCard = await eventually(
    () =>
      page.evaluate(() => {
        const card = [...document.querySelectorAll('article.design')].find((el) => el.querySelector('h3')?.textContent.startsWith('Design B'));
        return card ? Object.fromEntries([...card.querySelectorAll('.facts > div')].map((row) => [row.querySelector('dt').textContent, row.querySelector('dd').textContent])) : null;
      }),
    (facts) => facts !== null && facts['Floor area'] === '–',
    5_000,
  );
  check(
    cornerCard !== null && ['Floor area', 'Height', 'Footprint'].every((name) => cornerCard[name] === '–'),
    `on Corner plot the Design B card shows an en dash for floor area, height and footprint (${JSON.stringify(cornerCard)}) (AC-107)`,
  );
  await loadExample('narrow');
  await eventually(() => resultRow('Result').locator('td').allInnerTexts(), (t) => t.length === 2 && /^Fail/.test(t[1]), 5_000);

  // AC-94, AC-95: an office on a road under 12 m is capped at 5,000 m²; the headline is that limit, a muted line says why, and shares are against it.
  check(await page.locator('#panel input[name="building-type"][value="office"]').isChecked(), 'the Office type is still chosen on the Narrow road example');
  const capHeadline = (await page.locator('.summary-headline').innerText()).replace(/\s/g, ' ');
  const capReason = (await page.locator('.summary-limit-reason').innerText()).replace(/\s/g, ' ');
  check(capHeadline === 'Up to 5,000 m² of floor area on this plot', `an office on the 7 m road reads "${capHeadline}", the cap and not 8 x the plot (AC-94)`);
  check(capReason === 'Office on a road under 12 m: capped at 5,000 m²', `the reason line reads "${capReason}" (AC-94)`);
  const capShares = await resultRow('Floor area').locator('.summary-share').allInnerTexts();
  const capAreas = await resultRow('Floor area').locator('.summary-value').allInnerTexts();
  check(capShares.length === 2 && capShares.every((t, i) => t === `${Math.round((toNumber(capAreas[i]) / 5000) * 100)}% of the limit`) && capShares[1].startsWith('100%'), `the shares are against 5,000 m² (${JSON.stringify(capShares)}) (AC-95)`);
  const reasonColor = await page.locator('.summary-limit-reason').evaluate((el) => getComputedStyle(el).color);
  const headlineColor = await page.locator('.summary-headline').evaluate((el) => getComputedStyle(el).color);
  check(reasonColor !== headlineColor, 'the reason line is muted next to the headline (AC-94)');
  const reasonBox = await page.locator('.summary-limit-reason').boundingBox();
  const capRowBox = await resultRow('Floor area').boundingBox();
  const capPanel = await page.locator('#panel').boundingBox();
  const boxEnds = (b) => b && `${Math.round(b.y)}-${Math.round(b.y + b.height)}`;
  check(inside(reasonBox, capPanel) && inside(capRowBox, capPanel), `with the reason line shown, the headline reason (${boxEnds(reasonBox)}) and the Floor area row (${boxEnds(capRowBox)}) are still inside the visible panel (${boxEnds(capPanel)}) (AC-96)`);
  await page.screenshot({ path: SHOT_SUMMARY_OFFICE });
  console.log(`screenshot: ${SHOT_SUMMARY_OFFICE}`);

  // AC-98: a Details disclosure the user opened stays open while a road width is typed, and the road box keeps focus.
  const detailsOpen = () => page.locator('.rule .rule-details').evaluateAll((els) => els.map((el) => el.open));
  await page.locator('.rule .rule-details summary').nth(2).click();
  const openedOne = await detailsOpen();
  check(openedOne[2] === true && openedOne.filter(Boolean).length === 1, 'opening the third rule Details opens only that one (AC-98)');
  const roadBox = page.locator('.road-row input[type="text"]').first();
  await roadBox.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('9');
  await eventually(() => resultRow('Result').locator('td').nth(1).innerText(), (t) => /road is 9\s*m wide/i.test(t), 5_000);
  await page.keyboard.type('.5');
  const rebuilt = await eventually(() => resultRow('Result').locator('td').nth(1).innerText(), (t) => /road is 9\.5\s*m wide/i.test(t), 5_000);
  const openAfter = await detailsOpen();
  const focusKept = await page.evaluate(() => document.activeElement?.matches('.road-row input[type="text"]') === true && document.activeElement.value === '9.5');
  check(openAfter[2] === true && openAfter.filter(Boolean).length === 1, `the opened Details stays open after typing a road width (${JSON.stringify(openAfter)}; ${JSON.stringify(rebuilt)}) (AC-98)`);
  check(focusKept, 'the road width box keeps focus while the results rebuild (AC-98)');
  // A new plot starts with every Details closed again.
  await loadExample('regular');
  await eventually(detailsOpen, (o) => o.length > 0, 5_000);
  check((await detailsOpen()).every((open) => !open), 'loading another example plot closes every Details (AC-98)');
  await page.context().close();
}

// AC-116 to AC-123: the what-if lines under the summary table. An office on a road under 12 m shows what a 12 m road would allow
// within a second of the last change, the lines stay marked as updating while a road width is typed, switching the building type
// clears them at once and then shows the other type's line, and typing in the road width box keeps keyboard focus throughout.
async function checkWhatIfLines(browser) {
  const page = await openApp(browser, { width: 1440, height: 900 });
  await page.locator('[data-example="regular"]').click();
  await page.waitForSelector('.summary', { state: 'attached', timeout: 10_000 });
  const lines = () => page.locator('.what-if li').allInnerTexts();
  const clean = (texts) => texts.map((t) => t.replace(/\s/g, ' '));
  const roadFocused = (value) => page.evaluate((v) => document.activeElement?.matches('.road-row input[type="text"]') === true && document.activeElement.value === v, value);

  // The "Regular plot" example is about 2,030 m², so as an office on an 8 m road the cap lifts only at 12 m.
  await page.locator('label.choice', { hasText: 'Office' }).click();
  await page.waitForFunction(() => document.querySelector('.summary-limit-reason') === null, null, { timeout: 5_000 });
  // The lines for the office arrive within a second; the width is typed once they are there, so there are earlier lines to mark as updating.
  await eventually(async () => ((await page.locator('.what-if').getAttribute('aria-busy')) === null ? (await lines()).length : 0), (n) => n > 0, 3_000);
  const road = page.locator('.road-row input[type="text"]').first();
  await road.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('8');
  const typedAt = Date.now();
  await eventually(() => page.locator('.summary-limit-reason').count(), (n) => n === 1, 5_000);
  check((await page.locator('.what-if').getAttribute('aria-busy')) === 'true', 'until the new lines arrive, the earlier ones stay and are marked as updating (AC-123)');
  const twelve = await eventually(async () => clean(await lines()).find((t) => /^On a 12 m road: up to [\d,]+ m² \(now 5,000 m²\)\.$/.test(t)) ?? '', Boolean, 1_000 - (Date.now() - typedAt));
  const elapsed = Date.now() - typedAt;
  check(twelve !== '' && elapsed <= 1_000, `the 12 m line "${twelve}" is shown within 1 s of the last change (${elapsed} ms) (AC-116, AC-123)`);
  check((await page.locator('.what-if').getAttribute('aria-busy')) === null, 'the lines are no longer marked as updating once the new ones are shown (AC-123)');
  check(await roadFocused('8'), 'the road width box keeps keyboard focus while the what-if lines update (AC-123)');
  const table = await page.locator('.summary-table').boundingBox();
  const list = await page.locator('.what-if').boundingBox();
  check(table !== null && list !== null && list.y >= table.y + table.height - 1, 'the what-if lines sit below the comparison table, so the headline and Floor area row stay in view (AC-96)');

  // AC-119: the type line follows the building type.
  const typeLine = async () => clean(await lines()).find((t) => t.startsWith('As ')) ?? '';
  const asCondo = await eventually(typeLine, (t) => t.startsWith('As a condominium: up to'), 3_000);
  check(/^As a condominium: up to [\d,]+ m² \(\+[\d,]+ m²\): a condominium has no 5,000 m² cap on a road under 12 m\.$/.test(asCondo), `as an office on 8 m the type line reads "${asCondo}" (AC-119)`);
  // AC-123: switching the building type clears the lines at once, and the earlier type's line does not come back before the new set.
  await page.evaluate(() => {
    window.__staleLineSeen = false;
    let cleared = false;
    window.__staleLineWatch = new MutationObserver(() => {
      const items = [...document.querySelectorAll('.what-if li')];
      // Until the page redraws after the click the old lines are still there; once the list has been emptied, the line that
      // belonged to the office ("As a condominium") must not come back while Condominium is the chosen type.
      if (items.length === 0) cleared = true;
      const condominiumChosen = document.querySelector('label.choice:has(input:checked)')?.textContent.includes('Condominium') === true;
      if (cleared && condominiumChosen && items.some((li) => li.textContent.startsWith('As a condominium'))) window.__staleLineSeen = true;
    });
    window.__staleLineWatch.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  await page.locator('label.choice', { hasText: 'Condominium' }).click();
  const clearedCount = await eventually(() => page.locator('.what-if li').count(), (n) => n === 0, 1_000);
  check(clearedCount === 0, 'switching the building type clears the earlier what-if lines at once (AC-123)');
  check((await page.locator('.what-if').getAttribute('aria-busy')) === null, 'the cleared list is not marked as updating (AC-123)');
  const asOffice = await eventually(typeLine, (t) => t.startsWith('As an office'), 3_000);
  const staleSeen = await page.evaluate(() => {
    window.__staleLineWatch.disconnect();
    return window.__staleLineSeen;
  });
  check(staleSeen === false, 'the line for the building type the user left is not shown again after the switch (AC-123)');
  check(/^As an office: up to 5,000 m² \(\u2212[\d,]+ m²\): an office on a road under 12 m is capped at 5,000 m²\.$/.test(asOffice), `switching to a condominium changes the type line to "${asOffice}" (AC-119)`);

  // AC-123: a longer width types on without losing focus, and the lines settle on the last width: 12 m or wider shows no road line.
  await road.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('1');
  await page.keyboard.type('2');
  const settled = await eventually(async () => ((await page.locator('.what-if').getAttribute('aria-busy')) === null ? clean(await lines()) : null), (t) => t !== null && !t.some((l) => l.startsWith('On a ')), 2_000);
  check(Array.isArray(settled) && !settled.some((l) => l.startsWith('On a ')), `at 12 m no road line is shown (${JSON.stringify(settled)}) (AC-118)`);
  check(await roadFocused('12'), 'the road width box keeps keyboard focus after typing two characters (AC-123)');

  // AC-116: on a plot with two roads, the line starts with the title the road list shows for the wider road.
  await page.locator('[data-example="corner"]').click();
  await page.locator('label.choice', { hasText: 'Office' }).click();
  const boxes = page.locator('.road-row input[type="text"]');
  for (const [order, width] of [[0, '6'], [1, '8']]) {
    await boxes.nth(order).click();
    await page.keyboard.press('Control+A');
    await page.keyboard.type(width);
  }
  const named = await eventually(async () => clean(await lines()).find((t) => t.startsWith('Road ')) ?? '', Boolean, 3_000);
  const widerTitle = clean([await page.locator('.road-row').nth(1).locator('.road-title').innerText()])[0];
  check(/^Road 2 at 12 m: up to [\d,]+ m² \(now 5,000 m²\)\.$/.test(named), `with roads of 6 m and 8 m the 12 m line names the wider road: "${named}" (AC-116)`);
  check(widerTitle.startsWith('Road 2'), `the road list titles that road "${widerTitle}" (AC-116)`);
  await page.context().close();
}

// The road-width slider beside each width box (AC-110 to AC-115): range and marks, setting it, typing against it, the keyboard, and a phone.
async function checkRoadWidthSlider(browser) {
  const addressHash = (p) => p.evaluate(() => window.location.hash);
  const loadP1 = (p, roads) =>
    p.evaluate(({ ring, roads }) => window.__plotStudio.dispatch({ type: 'loadPlot', vertices: ring, roads }), { ring: P1, roads });
  const flat = (text) => text.replace(/\s/g, ' ');
  const sliderOf = (p, order = 0) => p.locator('.road-row').nth(order).locator('input[type="range"]');
  const boxOf = (p, order = 0) => p.locator('.road-row').nth(order).locator('input[type="text"]');
  const resultRow = (p) => p.locator('.summary-table tbody tr').filter({ has: p.locator('th:text-is("Result")') });
  // The page redraws on the next animation frame, so a value is read again until it is the wanted one.
  const settledText = (locator, want) => eventually(() => locator.inputValue(), (v) => v === want, 3_000);

  const page = await openApp(browser, { width: 1440, height: 900 });
  await loadP1(page, [{ edgeIndex: 0, widthM: 12 }]);
  await page.waitForSelector('.summary', { state: 'attached', timeout: 10_000 });
  const slider = sliderOf(page);
  const box = boxOf(page);

  // AC-110: a range slider of 3 to 30 m in 0.5 m steps beside the box, with the two marks. The box stays.
  check((await page.locator('.road-row input[type="range"]').count()) === 1 && (await box.count()) === 1, 'the road row has its width box and one range slider (AC-110)');
  const attrs = await slider.evaluate((el) => ({ min: el.min, max: el.max, step: el.step, value: el.value, list: [...(el.list?.options ?? [])].map((o) => o.value) }));
  check(attrs.min === '3' && attrs.max === '30' && attrs.step === '0.5' && attrs.value === '12', `the slider runs ${attrs.min} to ${attrs.max} in steps of ${attrs.step} and sits at the 12 m road (${attrs.value}) (AC-110)`);
  check(JSON.stringify(attrs.list) === JSON.stringify(['10', '12']), `the slider's datalist marks 10 and 12 m (${JSON.stringify(attrs.list)}) (AC-110)`);
  const marks = await page.locator('.road-row .road-mark').allInnerTexts();
  check(JSON.stringify(marks.map(flat)) === JSON.stringify(['10 m · tower', '12 m · office over 5,000 m²']), `the visible marks read ${JSON.stringify(marks)} (AC-110)`);
  check((await page.locator('.road-row .road-mark').first().isVisible()) && (await page.locator('.road-row .road-mark').nth(1).isVisible()), 'both marks are visible (AC-110)');
  const sliderBox = await slider.boundingBox();
  check(sliderBox !== null && sliderBox.height >= 44, `the slider is at least 44 px tall (${sliderBox && Math.round(sliderBox.height)} px) (AC-110)`);
  // The marks sit on the track's scale: the 10 m label ends at its value's place and the 12 m label starts at its own.
  const markX = await page.locator('.road-row .road-mark').evaluateAll((els) => els.map((el, i) => el.getBoundingClientRect()[i === 0 ? 'right' : 'left']));
  const thumb = 24;
  const expectX = (value) => sliderBox.x + thumb / 2 + (sliderBox.width - thumb) * ((value - 3) / 27);
  check(Math.abs(markX[0] - expectX(10)) <= 2 && Math.abs(markX[1] - expectX(12)) <= 2, `the marks sit at 10 m and 12 m along the track (${markX.map(Math.round)} against ${[10, 12].map((v) => Math.round(expectX(v)))}) (AC-110)`);

  // AC-114: the accessible name carries the row's road label.
  const title = (await page.locator('.road-row .road-title').first().innerText()).trim();
  const name = await slider.getAttribute('aria-label');
  check(title !== '' && name !== null && name.includes(title) && (await page.getByRole('slider', { name: new RegExp(title) }).count()) === 1, `the slider's accessible name "${name}" names the row's road "${title}" (AC-114)`);

  // AC-111: setting the slider updates the box, the summary and the page address without a reload.
  const historyBefore = await page.evaluate(() => window.history.length);
  const resultBefore = flat(await resultRow(page).innerText());
  await slider.fill('7');
  const narrow = await eventually(() => resultRow(page).innerText().then(flat), (t) => t !== resultBefore, 5_000);
  check((await settledText(box, '7')) === '7' && narrow !== resultBefore, `setting the slider to 7 puts 7 in the box and changes the summary (${JSON.stringify(narrow)}) (AC-111)`);
  check((await eventually(() => addressHash(page), (h) => h.includes('r=0:7'), 5_000)).endsWith('r=0:7'), 'the page address carries the 7 m road after the slider moves (AC-111)');
  await slider.fill('10.5');
  check((await settledText(box, '10.5')) === '10.5' && (await eventually(() => addressHash(page), (h) => h.includes('r=0:10.5'), 5_000)).endsWith('r=0:10.5'), 'a half-metre slider value reaches the box and the address as 10.5 (AC-111)');
  const widened = await eventually(() => resultRow(page).innerText().then(flat), (t) => !/7 m wide/.test(t), 5_000);
  check(!/7 m wide/.test(widened), `the summary stops blaming the 7 m road once the slider is at 10.5 (${JSON.stringify(widened)}) (AC-111)`);
  check((await page.evaluate(() => window.history.length)) === historyBefore, 'moving the slider adds no history entries (AC-111, AC-76)');
  // A real drag along the track: the thumb ends where the pointer is, and the box shows that value.
  const dragTo = expectX(20);
  const y = sliderBox.y + sliderBox.height / 2;
  await page.mouse.move(expectX(10.5), y);
  await page.mouse.down();
  await page.mouse.move(dragTo, y, { steps: 6 });
  await page.mouse.up();
  const dragged = Number(await slider.inputValue());
  await settledText(box, String(dragged));
  check(Math.abs(dragged - 20) <= 0.5 && Number(await box.inputValue()) === dragged, `dragging the thumb to the 20 m place gives ${dragged} in the slider and the box (AC-111)`);

  // AC-112: typing a valid width moves the slider while the caret stays in the box, even a character at a time.
  await box.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('12.3', { delay: 100 });
  check((await slider.inputValue()) === '12.5', `typing 12.3 moves the slider to the nearest half metre (${await slider.inputValue()}) (AC-112)`);
  check(await box.evaluate((el) => document.activeElement === el && el.value === '12.3' && el.selectionStart === 4 && el.selectionEnd === 4), 'focus and the caret stay in the box while the slider follows (AC-112)');
  const rowKept = await page.locator('.road-row').first().evaluate((el) => (window.__rowBefore = el) && true);
  await page.keyboard.type('4', { delay: 100 });
  check(rowKept && (await page.locator('.road-row').first().evaluate((el) => el === window.__rowBefore)) && (await box.evaluate((el) => document.activeElement === el)), 'the road row is the same element after another keystroke (AC-112)');

  // AC-113: a width outside the range keeps its text and parks the slider at the end; a rejected one keeps the previous position.
  await box.fill('2');
  const slider2 = await settledText(slider, '3');
  check((await box.inputValue()) === '2' && slider2 === '3', `a typed 2 stays in the box and the slider sits at 3 (box ${await box.inputValue()}, slider ${slider2}) (AC-113)`);
  await box.fill('40');
  const slider40 = await settledText(slider, '30');
  check((await box.inputValue()) === '40' && slider40 === '30', `a typed 40 stays in the box and the slider sits at 30 (box ${await box.inputValue()}, slider ${slider40}) (AC-113)`);
  check((await eventually(() => addressHash(page), (h) => h.endsWith('r=0:40'), 5_000)).endsWith('r=0:40'), 'the results and the address use the typed 40 m road although the slider ends at 30 m (AC-113)');
  await box.fill('16');
  await settledText(slider, '16');
  await box.fill('abc');
  await eventually(() => page.locator('.road-row .field-error').first().isVisible(), Boolean, 3_000);
  check((await slider.inputValue()) === '16' && (await page.locator('.road-row .field-error').first().isVisible()), 'a rejected width shows its message and the slider stays at the last valid 16 m (AC-113)');
  await box.fill('12');
  await settledText(slider, '12');

  // AC-114: Tab reaches the slider, and an arrow key moves it 0.5 m with the same effect as dragging it.
  await box.click();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  check(await slider.evaluate((el) => document.activeElement === el), 'Tab from the width box reaches the slider (AC-114)');
  await page.keyboard.press('ArrowRight');
  const arrowed = await settledText(box, '12.5');
  check(arrowed === '12.5' && (await slider.inputValue()) === '12.5', `ArrowRight adds half a metre (box ${arrowed}, slider ${await slider.inputValue()}) (AC-114)`);
  check((await eventually(() => addressHash(page), (h) => h.includes('r=0:12.5'), 5_000)).endsWith('r=0:12.5'), 'the arrow key reaches the page address (AC-114, AC-111)');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  const lowered = await settledText(box, '11.5');
  check(lowered === '11.5', `two ArrowLeft presses take it to 11.5 (${lowered}) (AC-114)`);
  // The ring is drawn on the thumb, which a script cannot read as computed style, so the rule that draws it is read from the style sheet.
  check(await page.evaluate(() => [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]).some((rule) => /:focus-visible::-webkit-slider-thumb/.test(rule.selectorText ?? '') && /outline:\s*3px solid/.test(rule.style.cssText))), 'the focused slider has a visible focus ring on its thumb (AC-114)');
  await page.screenshot({ path: join(SHOT_DIR, 'plot-studio-road-slider-1440x900.png') });
  await page.context().close();

  // AC-115: at 390 x 844 with two road edges, each box and slider is visible and nothing scrolls sideways.
  const phone = await openApp(browser, { width: 390, height: 844 });
  await loadP1(phone, [{ edgeIndex: 0, widthM: 12 }, { edgeIndex: 1, widthM: 16 }]);
  await phone.waitForSelector('.summary', { state: 'attached', timeout: 10_000 });
  check((await phone.locator('.road-row').count()) === 2, 'two road rows are shown at 390 x 844 (AC-115)');
  for (const order of [0, 1]) {
    await boxOf(phone, order).scrollIntoViewIfNeeded();
    const shapes = await phone.evaluate((n) => {
      const row = document.querySelectorAll('.road-row')[n];
      const rect = (el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, width: r.width, height: r.height };
      };
      return { box: rect(row.querySelector('input[type="text"]')), slider: rect(row.querySelector('input[type="range"]')), marks: [...row.querySelectorAll('.road-mark')].map((el) => rect(el)), row: rect(row) };
    }, order);
    const inside = (r) => r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= 390;
    check(inside(shapes.box) && inside(shapes.slider) && shapes.slider.height >= 44, `road ${order + 1}: the box (${Math.round(shapes.box.width)} px) and the slider (${Math.round(shapes.slider.width)} px) are on screen at 390 px (AC-115)`);
    check(shapes.marks.every((r) => inside(r) && r.right <= shapes.row.right), `road ${order + 1}: both marks fit inside the row at 390 px (AC-115)`);
    check((await sliderOf(phone, order).isVisible()) && (await boxOf(phone, order).isVisible()), `road ${order + 1}: the box and the slider are visible (AC-115)`);
  }
  await sliderOf(phone, 1).fill('18');
  check((await settledText(boxOf(phone, 1), '18')) === '18' && (await boxOf(phone, 0).inputValue()) === '12', 'the second slider sets its own box and leaves the first road alone (AC-115)');
  const wide = await phone.evaluate(() => {
    const panel = document.getElementById('panel');
    return { page: document.documentElement.scrollWidth - window.innerWidth, panel: panel.scrollWidth - panel.clientWidth };
  });
  check(wide.page <= 0 && wide.panel <= 0, `no horizontal scroll of the page (${wide.page} px) or the panel (${wide.panel} px) at 390 x 844 with two roads (AC-115)`);
  await phone.locator('.road-list').scrollIntoViewIfNeeded();
  await phone.screenshot({ path: join(SHOT_DIR, 'plot-studio-road-slider-390x844.png') });
  await phone.context().close();
}

// Building type and Thai land units, on plot P1 with a 12 m road (AC-40, AC-41, AC-44, AC-48, AC-66, AC-69). Its own page.
async function checkBuildingTypeAndThaiUnits(browser) {
  const page = await openApp(browser, { width: 1440, height: 900 });
  const dispatchAll = (actions) => page.evaluate((list) => list.forEach((a) => window.__plotStudio.dispatch(a)), actions);
  const waitForPanel = (text) =>
    page.waitForFunction((t) => document.querySelector('#panel')?.innerText.replace(/\u00a0/g, ' ').includes(t), text, { timeout: 10_000 });
  const typeRadio = (value) => page.locator(`#panel input[name="building-type"][value="${value}"]`);
  const flat = (text) => text.replace(/\s+/g, ' ').replace(/\u00a0/g, ' ').trim();
  // The first figure on a design card is its floor area; textContent also reads the card that is hidden.
  const floorArea = (regime) =>
    page.evaluate((r) => {
      const dd = document.querySelector(`#design-panel-${r} .facts dd`);
      return Number((dd?.textContent ?? '').replace(/[^0-9.]/g, ''));
    }, regime);
  const snapshot = async () => ({
    roadRows: await page.locator('.road-row').count(),
    roadHint: flat(await page.locator('.road-row .road-hint').first().innerText()),
    roadWidth: await page.locator('.road-row input[type="text"]').inputValue(),
    plotArea: flat(await page.locator('.step .facts dd').first().innerText()),
    totalA: await floorArea('A'),
    totalB: await floorArea('B'),
  });

  // AC-40: exactly two options, Condominium selected at the start, operable by keyboard and mouse.
  const group = page.locator('#panel [role="radiogroup"][aria-labelledby="building-type-label"]');
  check((await group.count()) === 1 && flat(await page.locator('#building-type-label').innerText()) === 'Building type', 'the building type is a labelled radio group (AC-40)');
  const labels = (await group.locator('label').allInnerTexts()).map(flat);
  check(labels.length === 2 && labels[0] === 'Condominium' && labels[1] === 'Office', `the building type offers exactly Condominium and Office (${labels.join(', ')}) (AC-40)`);
  check((await typeRadio('condominium').isChecked()) && !(await typeRadio('office').isChecked()), 'Condominium is selected when the tool opens (AC-40)');
  await typeRadio('condominium').focus();
  await page.keyboard.press('ArrowRight');
  check(await typeRadio('office').isChecked(), 'the right arrow moves the building type to Office (AC-40)');
  await page.keyboard.press('ArrowLeft');
  check(await typeRadio('condominium').isChecked(), 'the left arrow moves the building type back to Condominium (AC-40)');
  check(!(await panelText(page)).includes('Office rules arrive'), 'no "Office rules arrive" note is shown for either type (AC-40)');

  // Plot P1 with a 12 m road.
  await dispatchAll([
    ...P1.map((point) => ({ type: 'addVertex', point })),
    { type: 'closePlot' },
    { type: 'toggleRoadEdge', index: 0 },
    { type: 'setRoadWidthText', edgeIndex: 0, text: '12' },
  ]);
  await page.waitForSelector('.design', { timeout: 10_000 });

  // AC-66: the area row shows the m² figure with the Thai units next to it.
  const condo = await snapshot();
  check(/^2,00\d m²/.test(condo.plotArea) && condo.plotArea.includes('1 rai 1 ngan 0 sq wah'), `P1 shows "${condo.plotArea}" (AC-66)`);

  // AC-41 and AC-44: Office with a mouse click changes the totals, and Condominium restores them; the plot and road do not change.
  // The rules' legal text is inside closed <details>, so read textContent, not the rendered text.
  const rulesText = async () => flat(await page.locator('.rules').evaluate((el) => el.textContent));
  check((await rulesText()).includes('max(30% of plot, 4% of floor area)'), 'Condominium shows the 30% open-space rule (AC-41)');
  await page.click('#panel label.choice:has(input[value="office"])');
  await page.waitForFunction(() => document.querySelector('#panel .rules')?.textContent.includes('max(10% of plot, 4% of floor area)'), null, { timeout: 10_000 });
  const office = await snapshot();
  check(await typeRadio('office').isChecked(), 'clicking Office selects it (AC-40)');
  check(office.totalA !== condo.totalA || office.totalB !== condo.totalB, `the totals change with Office (A ${condo.totalA} to ${office.totalA}, B ${condo.totalB} to ${office.totalB}) (AC-41)`);
  check((await rulesText()).includes('(rail-station exception not checked)'), 'the rules list gains the office floor-area line (AC-41)');
  check(office.roadRows === condo.roadRows && office.roadHint === condo.roadHint && office.roadWidth === condo.roadWidth && office.plotArea === condo.plotArea, 'the plot outline, road rows and road width are unchanged by the switch (AC-41)');
  // Design B's 16,000 m² is the limit it fills with whole floors, so the total sits just below it (the engine tests allow one m² per floor).
  check(office.totalB <= 16000 && office.totalB >= 15900 && office.totalB === condo.totalB && office.totalA < 10000, `Office on P1 with a 12 m road: Design B ${office.totalB} m² (the same as Condominium, at the 16,000 m² limit), Design A ${office.totalA} m² (AC-44)`);
  await page.click('#panel label.choice:has(input[value="condominium"])');
  await page.waitForFunction(() => document.querySelector('#panel .rules')?.textContent.includes('max(30% of plot, 4% of floor area)'), null, { timeout: 10_000 });
  const back = await snapshot();
  check(JSON.stringify(back) === JSON.stringify(condo), 'switching back to Condominium restores the totals, road rows and width text (AC-41)');

  // AC-69: a vertex move changes the Thai text together with the m² figure.
  const thaiOf = (m2) => {
    const sqWah = Math.round(m2 / 4);
    return `${Math.floor(sqWah / 400)} rai ${Math.floor((sqWah % 400) / 100)} ngan ${sqWah % 100} sq wah`;
  };
  // The area row is read the same way before and after, in the page, as the text a user sees (the Thai line is a block, so its
  // text is separated by whitespace in innerText but not in textContent). An empty or missing row while the panel redraws
  // gives '', which never counts as a figure.
  const areaRow = () =>
    page.evaluate(() => (document.querySelector('.step .facts dd')?.innerText ?? '').replace(/\s+/g, ' ').replace(/\u00a0/g, ' ').trim());
  const isAreaFigure = (text) => /^[\d,.]+ m\u00b2 \d+ rai \d+ ngan \d+ sq wah$/.test(text);
  const areaBefore = await eventually(areaRow, isAreaFigure);
  check(isAreaFigure(areaBefore), `the area row shows a figure before the vertex move ("${areaBefore}") (AC-69)`);
  const moved = await page.evaluate((point) => {
    window.__plotStudio.dispatch({ type: 'moveVertex', index: 2, point });
    return true;
  }, metresToLngLat([30, 25]));
  check(moved, 'the vertex move was dispatched on a closed plot with results (AC-69)');
  const areaAfter = await eventually(areaRow, (text) => isAreaFigure(text) && text !== areaBefore, 15_000);
  const m2After = Number(areaAfter.match(/^([\d,.]+) m²/)?.[1].replace(/,/g, ''));
  check(areaAfter !== areaBefore && areaAfter.includes(thaiOf(m2After)) && !areaAfter.includes('1 rai 1 ngan 0 sq wah'), `a vertex move updates the Thai units with the m² figure ("${areaBefore}" to "${areaAfter}") (AC-69)`);

  // AC-48: on a plot too small for any floor, the message names the selected type.
  await dispatchAll([{ type: 'clearPlot' }]);
  await dispatchAll([
    ...metresLngLatRing([[-10, -10], [10, -10], [10, 10], [-10, 10]]).map((point) => ({ type: 'addVertex', point })),
    { type: 'closePlot' },
    { type: 'toggleRoadEdge', index: 0 },
    { type: 'setRoadWidthText', edgeIndex: 0, text: '12' },
  ]);
  await waitForPanel('Too small for a condo floor');
  await page.click('#panel label.choice:has(input[value="office"])');
  await waitForPanel('Too small for an office floor');
  const tiny = flat(await panelText(page));
  check(/Design A: Too small for an office floor \(400 m² minimum\)/.test(tiny) && !/condo floor/.test(tiny), 'Office names an office floor, not a condo floor, in the too-small message (AC-48)');
  await page.context().close();
}

// The rule stepper on plot P1 with a 12 m road (AC-49, AC-51 to AC-54, AC-56, AC-57, AC-59). Its own page.
async function checkRuleStepper(browser) {
  const page = await openApp(browser, { width: 1440, height: 900 });
  const dispatchAll = (actions) => page.evaluate((list) => list.forEach((a) => window.__plotStudio.dispatch(a)), actions);
  const flat = (text) => text.replace(/\s+/g, ' ').replace(/\u00a0/g, ' ').trim();
  const radio = (id) => page.locator(`#panel input[name="rule-step"][value="${id}"]`);
  const caption = async () => flat(await page.locator('.step-caption').innerText());
  const selectedStep = () => page.evaluate(() => document.querySelector('#panel input[name="rule-step"]:checked')?.value ?? null);
  const figures = (text) => [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, '')));
  const near = (value, expected, tolerance = 3) => Math.abs(value - expected) <= tolerance;
  const showDesign = async (regime) => {
    await page.click(`[data-action="show-${regime}"]`);
    await page.waitForFunction((r) => document.querySelector(`#design-tab-${r}`)?.getAttribute('aria-selected') === 'true', regime, { timeout: 5_000 });
  };
  const stepTo = async (id) => {
    await page.click(`#panel label.choice:has(input[value="${id}"])`);
    return eventually(selectedStep, (v) => v === id);
  };
  // The plain line is the one in the specification (AC-54); it is spelled out here because the page's code is not importable.
  const PLAIN_LINE = 'Each point of the building can be at most twice as high as its distance to the far side of the road.';

  // AC-59: with no road width there are no results, and no stepper.
  await dispatchAll([...P1.map((point) => ({ type: 'addVertex', point })), { type: 'closePlot' }]);
  await page.waitForFunction(() => document.querySelector('#panel')?.innerText.includes('road'), null, { timeout: 10_000 });
  check((await page.locator('.stepper').count()) === 0 && !(await panelText(page)).includes('Apply the rules one at a time'), 'the stepper is not shown before a road edge has a width (AC-59)');
  await dispatchAll([{ type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '12' }]);
  await page.waitForSelector('.design', { timeout: 10_000 });
  await cameraSettled(page);

  // AC-49: five steps in order, Floor-area cap selected, each step reachable by keyboard.
  const names = (await page.locator('.stepper .step-name').allInnerTexts()).map(flat);
  check(JSON.stringify(names) === JSON.stringify(['Plot', 'Road building line', 'Setbacks', 'Height plane', 'Floor-area cap']), `the stepper has its five steps in order (${names.join(', ')}) (AC-49)`);
  check((await page.locator('#panel [role="radiogroup"].stepper').count()) === 1, 'the steps form one labelled radio group (AC-49)');
  check((await selectedStep()) === 'far-cap', 'Floor-area cap is selected by default (AC-49)');
  const inOrder = ['plot', 'building-line', 'setbacks', 'height-plane', 'far-cap'];
  await radio('far-cap').focus();
  const visited = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('ArrowLeft');
    visited.push(await eventually(selectedStep, (v) => v !== (i === 0 ? 'far-cap' : visited[i - 1])));
  }
  check(JSON.stringify(visited) === JSON.stringify(['height-plane', 'setbacks', 'building-line', 'plot']), `the left arrow walks back through the steps (${visited.join(', ')}) (AC-49)`);
  const forward = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('ArrowRight');
    forward.push(await eventually(selectedStep, (v) => v !== (i === 0 ? 'plot' : forward[i - 1])));
  }
  check(JSON.stringify(forward) === JSON.stringify(inOrder.slice(1)), `the right arrow walks forward to the last step (${forward.join(', ')}) (AC-49)`);

  // AC-50: the default step draws the design over the plot; the Plot step draws none of it (AC-51).
  const box = await plotScreenBox(page, P1);
  const tealOnLast = await eventually(() => tealPixels(page, box), (n) => n > 300);
  await stepTo('plot');
  const tealOnPlot = await eventually(() => tealPixels(page, box), (n) => n < tealOnLast - 300);
  check(tealOnLast > 300 && tealOnLast - tealOnPlot > 300, `the Plot step draws no design (teal pixels ${tealOnLast} on the last step, ${tealOnPlot} on Plot) (AC-50, AC-51)`);

  // AC-51 to AC-53, for both designs.
  await showDesign('B');
  const plot = await eventually(caption, (c) => c.startsWith('Plot:'));
  const plotFigure = figures(plot)[0];
  check(/^Plot: [\d,.]+ m²$/.test(plot) && near(plotFigure, 2000, 5), `the Plot caption states the plot area ("${plot}") (AC-51)`);
  await stepTo('building-line');
  const line = await eventually(caption, (c) => c.startsWith('Road building line'));
  check(/^Road building line: removes [\d,.]+ m² of buildable ground$/.test(line) && near(figures(line)[0], 48, 2), `the road building line removes about 48 m² ("${line}") (AC-52)`);
  await stepTo('setbacks');
  const setbacksB = await eventually(caption, (c) => c.startsWith('Setbacks'));
  const [removedB, fromB, toB] = figures(setbacksB);
  check(setbacksB.includes('Design B') && near(removedB, 888) && near(fromB, 1952) && near(toB, 1064), `Setbacks for Design B remove about 888 m², 1,952 to 1,064 ("${setbacksB}") (AC-53)`);
  await page.locator('.stepper').scrollIntoViewIfNeeded();
  await settle(page);
  await page.screenshot({ path: SHOT_SETBACKS });
  console.log(`screenshot: ${SHOT_SETBACKS}`);
  await showDesign('A');
  const setbacksA = await eventually(caption, (c) => c.includes('Design A'));
  const [removedA, fromA, toA] = figures(setbacksA);
  check((await selectedStep()) === 'setbacks' && near(removedA, 456) && near(fromA, 1952) && near(toA, 1496), `Setbacks for Design A remove about 456 m², 1,952 to 1,496 ("${setbacksA}") (AC-53, AC-56)`);

  // AC-54: the plain line first, then the front-face height; 36 m for Design B, and Design A is capped at 23 m.
  await stepTo('height-plane');
  const planeA = await eventually(caption, (c) => c.includes('capped at'));
  check(planeA.startsWith(PLAIN_LINE), 'the Height plane caption starts with the plain line about the far side of the road (AC-54)');
  check(planeA.includes('capped at 23 m (mid-rise)') && /m³ envelope$/.test(planeA), `Design A's Height plane caption names the 23 m cap and the volume ("${planeA.slice(PLAIN_LINE.length + 1)}") (AC-54)`);
  await showDesign('B');
  const planeB = await eventually(caption, (c) => c.includes('36 m'));
  check(planeB.startsWith(PLAIN_LINE) && planeB.includes('36 m at the front face') && !planeB.includes('capped') && /[\d,]+ m³ envelope$/.test(planeB), `Design B's Height plane caption gives 36 m at the front face and the volume ("${planeB.slice(PLAIN_LINE.length + 1)}") (AC-54)`);
  await page.locator('.stepper').scrollIntoViewIfNeeded();
  await settle(page);
  await page.screenshot({ path: SHOT_HEIGHT_PLANE });
  console.log(`screenshot: ${SHOT_HEIGHT_PLANE}`);

  // AC-55: the cap removes the floor area the plane could hold beyond the limit, per design.
  await stepTo('far-cap');
  const capB = await eventually(caption, (c) => c.startsWith('Floor-area cap'));
  check(/removes 9,7\d\d m² of floor area/.test(capB) && capB.includes('16,000 m²'), `Design B's floor-area cap removes about 9,718 m² against 16,000 m² ("${capB}") (AC-55)`);
  await showDesign('A');
  const capA = await eventually(caption, (c) => c.startsWith('Floor-area cap') && c !== capB);
  check(/removes 4\d\d m² of floor area/.test(capA) && capA.includes('10,000 m²'), `Design A's floor-area cap removes about 472 m² against 10,000 m² ("${capA}") (AC-55)`);
  check(/\(a mid-rise building must stay under 10,000 m²\)$/.test(capA) && !capA.includes('may have here'), `Design A's floor-area cap says a mid-rise building must stay under 10,000 m² ("${capA}") (AC-102)`);

  // AC-56, AC-57: the step is kept when the design, the road width or the building type changes.
  await stepTo('far-cap');
  await showDesign('B');
  const beforeType = await caption();
  await page.click('#panel label.choice:has(input[value="office"])');
  const officeCap = await eventually(caption, (c) => c !== beforeType);
  check((await selectedStep()) === 'far-cap' && officeCap.startsWith('Floor-area cap') && officeCap.includes('an office'), `switching the building type keeps the step and names the type in the caption ("${officeCap}") (AC-57)`);
  await stepTo('setbacks');
  const setbacksBefore = await eventually(caption, (c) => c.startsWith('Setbacks'));
  check((await selectedStep()) === 'setbacks', 'switching the design keeps the selected step (AC-56)');
  await page.fill('.road-row input[type="text"]', '16');
  const widened = await eventually(caption, (c) => c.startsWith('Setbacks') && c !== setbacksBefore, 15_000);
  check((await selectedStep()) === 'setbacks' && widened !== setbacksBefore, `a new road width keeps the step and recomputes its caption ("${setbacksBefore}" to "${widened}") (AC-57)`);

  // AC-58: a plot too narrow for any setback gives "No buildable area" on the later steps, and no error.
  await dispatchAll([{ type: 'clearPlot' }]);
  await dispatchAll([
    ...metresLngLatRing([[-4, -25], [4, -25], [4, 25], [-4, 25]]).map((point) => ({ type: 'addVertex', point })),
    { type: 'closePlot' },
    { type: 'toggleRoadEdge', index: 0 },
    { type: 'setRoadWidthText', edgeIndex: 0, text: '12' },
  ]);
  await page.waitForFunction(() => /^(39\d|40\d) m²/.test((document.querySelector('.step .facts dd')?.innerText ?? '').replace(/\u00a0/g, ' ')), null, { timeout: 10_000 });
  await page.waitForSelector('.stepper', { state: 'attached', timeout: 10_000 });
  await showDesign('B');
  await stepTo('height-plane');
  const none = await eventually(caption, (c) => c.endsWith('No buildable area'));
  check(none === `${PLAIN_LINE} No buildable area`, `a plot with no buildable ground says "No buildable area" after the plain line (AC-58) ("${none.slice(PLAIN_LINE.length + 1)}")`);
  await stepTo('far-cap');
  check((await eventually(caption, (c) => c === 'No buildable area')) === 'No buildable area', 'the floor-area cap also says "No buildable area" (AC-58)');
  check((await page.locator('#panel .callout.error').count()) === 0, 'no error is shown for a plot with no buildable ground (AC-58)');
  await page.context().close();
}

// The map failing to load shows a notice with Retry, drawing is held back, and Retry brings the map up. Its own page and
// context, without the console collector: the blocked requests are meant to fail.
async function checkMapFailure(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await context.route(/openfreemap\.org/, (route) => route.abort());
  await page.goto(`${BASE}?test`);
  await page.waitForFunction(() => window.__plotStudio, null, { timeout: 30_000 });
  await page.waitForSelector('.map-status.failed', { state: 'visible', timeout: 30_000 });
  check(/could not be loaded/.test(await page.locator('.map-status.failed').innerText()), 'a failed style shows "The map could not be loaded" with a Retry button');
  check((await page.locator('.map-status.loading').isVisible()) === false, 'the loading notice is gone once loading has failed');
  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(300);
  check((await panelText(page)).includes('Draw your plot'), 'clicking the map does not start a plot before the style has loaded');
  await context.unroute(/openfreemap\.org/);
  await context.route(/^https:\/\/tiles\.openfreemap\.org\//, serveFromNode);
  await page.click('.map-status.failed button');
  await page.waitForSelector('.map-status', { state: 'hidden', timeout: 60_000 });
  check(true, 'Retry loads the map and clears the notice');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForFunction(() => document.querySelector('#panel')?.innerText.includes('Drawing the plot'), null, { timeout: 10_000 });
  check(true, 'drawing works once the map has loaded');
  await context.close();
}

// AC-87: once the map has loaded, one tile request that fails does not bring the full-screen error back, and the map stays
// usable. The aborted request is the only console message this step allows.
async function checkTileFailureAfterLoad(browser) {
  const page = await openApp(browser, { width: 1440, height: 900 });
  await page.waitForSelector('.map-status.loading', { state: 'hidden', timeout: 30_000 });
  const noticeShown = () => page.locator('.map-status.failed').isVisible();
  check(!(await noticeShown()), 'no map failure notice after the first load (AC-87)');

  let armed = false;
  let abortedUrl = null;
  // Registered after the load, so it runs before the route that serves tiles from Node and passes every other request on.
  await page.context().route(/^https:\/\/tiles\.openfreemap\.org\/.*\.pbf/, (route) => {
    if (!armed) return route.fallback();
    armed = false;
    abortedUrl = route.request().url();
    const aborted = abortedUrl;
    expectConsoleError((_text, url) => url === aborted);
    return route.abort();
  });
  armed = true;
  // A view the map has not loaded yet, so it has to ask for tiles.
  await page.evaluate(() => window.__plotStudio.map.jumpTo({ center: [100.66, 13.8], zoom: 15.3 }));
  await eventually(async () => abortedUrl, Boolean, 30_000);
  check(abortedUrl !== null, 'one tile request was aborted after the first load (AC-87)');
  await eventually(() => page.evaluate(() => window.__plotStudio.map.loaded()), Boolean, 30_000);
  await page.waitForTimeout(500);
  check(!(await noticeShown()), 'a tile that fails after the first load does not show the full-screen map error (AC-87)');

  // The map still pans and zooms, and drawing still starts.
  const box = await page.locator('#map').boundingBox();
  const mid = [box.x + box.width / 2, box.y + box.height / 2];
  const start = await camera(page);
  await page.mouse.move(...mid);
  await page.mouse.wheel(0, -400);
  const zoomed = await eventually(() => camera(page), (c) => c.zoom > start.zoom + 0.2);
  check(zoomed.zoom > start.zoom + 0.2, `the map still zooms after a failed tile (${start.zoom.toFixed(2)} to ${zoomed.zoom.toFixed(2)}) (AC-87)`);
  await page.mouse.move(mid[0] + 150, mid[1]);
  await page.mouse.down();
  await page.mouse.move(mid[0] - 150, mid[1], { steps: 12 });
  await page.mouse.up();
  const panned = await eventually(() => camera(page), (c) => Math.abs(c.lng - zoomed.lng) > 1e-6 || Math.abs(c.lat - zoomed.lat) > 1e-6);
  check(Math.abs(panned.lng - zoomed.lng) > 1e-6 || Math.abs(panned.lat - zoomed.lat) > 1e-6, 'the map still pans after a failed tile (AC-87)');
  await page.mouse.click(...mid);
  await page.waitForFunction(() => document.querySelector('#panel')?.innerText.includes('Drawing the plot'), null, { timeout: 10_000 });
  check(true, 'drawing still starts after a failed tile (AC-87)');
  await eventually(() => page.evaluate(() => window.__plotStudio.map.loaded()), Boolean, 30_000);
  check(!(await noticeShown()), 'the map failure notice is still hidden at the end of the step (AC-87)');
  await page.context().close();
}

// AC-106: once the map has loaded, 5 or more failed tile requests within 10 s show the non-blocking notice, which does not cover
// the panel or the map controls and leaves the map usable; it goes away at the next idle with no new failure. The aborted
// requests are the only console messages this step allows, matched by their own URLs.
async function checkTileFailureNotice(browser) {
  const page = await openApp(browser, { width: 1440, height: 900 });
  await page.waitForSelector('.map-status.loading', { state: 'hidden', timeout: 30_000 });
  const notice = page.locator('.map-status.warning');
  check(!(await notice.isVisible()), 'no tile notice after a clean first load (AC-106)');

  // The results are drawn before the tiles start to fail, so the notice has a panel beside it to leave alone (AC-106).
  await page.locator('[data-example="regular"]').click();
  await page.waitForSelector('.summary', { state: 'attached', timeout: 10_000 });

  let armed = false;
  const abortedUrls = new Set();
  expectConsoleError((_text, url) => abortedUrls.has(url));
  await page.context().route(/^https:\/\/tiles\.openfreemap\.org\/.*\.pbf/, (route) => {
    if (!armed) return route.fallback();
    abortedUrls.add(route.request().url());
    return route.abort();
  });
  armed = true;
  // A view the map has not loaded yet, so it has to ask for tiles, all of which fail.
  await page.evaluate(() => window.__plotStudio.map.jumpTo({ center: [100.66, 13.8], zoom: 15.3 }));
  await notice.waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {});
  check(abortedUrls.size >= 5, `at least 5 tile requests were aborted after the first load (${abortedUrls.size}) (AC-106)`);
  check(await notice.isVisible(), 'the tile notice shows once 5 tile requests have failed (AC-106)');
  check((await notice.innerText()).trim() === 'Some map tiles failed to load. Check your connection.', 'the notice reads "Some map tiles failed to load. Check your connection." (AC-106)');
  check((await notice.getAttribute('role')) === 'status', 'the notice is a role="status" message, not an alert (AC-106)');
  check(!(await page.locator('.map-status.failed').isVisible()), 'the full-screen map failure notice stays hidden (AC-106, AC-87)');

  // Non-blocking: clear of the panel and the zoom controls, and the map still zooms.
  const noticeBox = await notice.boundingBox();
  const panelBox = await page.locator('#panel').boundingBox();
  const controlsBox = await page.locator('.maplibregl-ctrl-top-right').boundingBox();
  check(!intersects(noticeBox, panelBox) && !intersects(noticeBox, controlsBox), 'the notice covers neither the panel nor the map controls at 1440 x 900 (AC-106)');
  const box = await page.locator('#map').boundingBox();
  const start = await camera(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -400);
  const zoomed = await eventually(() => camera(page), (c) => c.zoom > start.zoom + 0.2);
  check(zoomed.zoom > start.zoom + 0.2, 'the map still zooms while the notice shows (AC-106)');
  await page.screenshot({ path: SHOT_TILE_NOTICE });
  console.log(`screenshot: ${SHOT_TILE_NOTICE}`);

  // On a phone the notice also stays clear of the zoom controls.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const phoneNotice = await notice.boundingBox();
  const phoneControls = await page.locator('.maplibregl-ctrl-top-right').boundingBox();
  check(await notice.isVisible(), 'the notice is still shown at 390 x 844 (AC-106)');
  check(phoneNotice !== null && phoneControls !== null && !intersects(phoneNotice, phoneControls) && phoneNotice.x >= 0 && phoneNotice.x + phoneNotice.width <= 390, 'the notice stays inside the screen and clear of the map controls at 390 x 844 (AC-106)');
  await page.setViewportSize({ width: 1440, height: 900 });

  // The notice is not in the panel's way: a road width typed while it is up is applied, and the results are still drawn.
  // Clicking the box fails if the notice covers it, so this also checks that the notice does not block the panel (AC-106).
  await page.locator('.road-row input[type="text"]').first().click({ timeout: 5_000 });
  await page.keyboard.press('Control+A');
  await page.keyboard.type('30');
  const applied = await eventually(() => page.evaluate(() => window.__plotStudio.roads().some((r) => r.widthM === 30)), Boolean, 10_000);
  check(applied, 'a road width typed while the tile notice is up is applied (AC-106)');
  check((await page.locator('.summary-table').count()) === 1 && (await page.locator('.design').count()) === 2, 'the summary and both design cards are still drawn after the width change (AC-106)');

  // Recovery: tiles load again, and the next idle with no new failure hides the notice.
  armed = false;
  await page.evaluate(() => window.__plotStudio.map.jumpTo({ center: [100.62, 13.78], zoom: 15.3 }));
  const cleared = await eventually(
    async () => {
      await settle(page);
      return !(await notice.isVisible());
    },
    Boolean,
    45_000,
  );
  check(cleared, 'the notice is hidden at the next idle once tiles load again (AC-106)');
  await page.context().close();
}

// AC-88: when the engine throws, the road rows and Clear stay usable, and a valid width brings the results back. The throw is
// forced once through the test hook, and that logged error is the only console message this step allows.
async function checkEngineErrorRecovery(browser) {
  const page = await openApp(browser, { width: 1440, height: 900 });
  const forced = expectConsoleError((text) => text.includes('The rules engine failed') && text.includes('Forced engine failure'));
  await page.evaluate(
    ({ points }) => {
      const { dispatch } = window.__plotStudio;
      for (const point of points) dispatch({ type: 'addVertex', point });
      dispatch({ type: 'closePlot' });
      dispatch({ type: 'toggleRoadEdge', index: 0 });
      dispatch({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    },
    { points: P1 },
  );
  await page.waitForSelector('.design', { timeout: 10_000 });
  const hook = await page.evaluate(() => typeof window.__plotStudio.failNextEvaluate);
  check(hook === 'function', 'the test hook failNextEvaluate is present under ?test (AC-88)');

  await page.evaluate((point) => {
    window.__plotStudio.failNextEvaluate();
    window.__plotStudio.dispatch({ type: 'moveVertex', index: 2, point });
  }, metresToLngLat([30, 25]));
  await page.waitForFunction(() => document.querySelector('#panel .callout.error')?.textContent.includes('rules engine hit an error'), null, { timeout: 10_000 });
  check((await panelText(page)).includes('The calculation failed'), 'a forced engine error shows the error message (AC-88)');
  check((await page.locator('.design').count()) === 0, 'no design card is shown while the engine reports an error (AC-88)');

  const widthBox = page.locator('.road-row input[type="text"]');
  check((await page.locator('.road-row').count()) === 1 && (await widthBox.isVisible()), 'the road row stays visible while the engine reports an error (AC-88)');
  check((await widthBox.isEnabled()) && (await widthBox.isEditable()), 'the road width box stays enabled and editable (AC-88)');
  check((await page.locator('[data-action="remove-road"]').isEnabled()) && (await page.locator('[data-action="clear"]').isEnabled()), 'the remove control and Clear stay enabled (AC-88)');

  await widthBox.fill('14');
  await page.waitForSelector('.design', { timeout: 10_000 });
  const recovered = await eventually(async () => ({ error: await page.locator('#panel .callout.error').count(), designs: await page.locator('.design').count() }), (r) => r.error === 0 && r.designs === 2);
  check(recovered.error === 0 && recovered.designs === 2, 'a valid road width brings both designs back without a reload (AC-88)');
  check(forced.hits === 1, `the forced engine error was logged once, not on every frame (${forced.hits}) (AC-88)`);
  await page.context().close();
}

// Design-colour pixels (teal when a design passes, red when it fails) in a screenshot of `clip`: how many there are, and the first
// and last rows that hold at least three of them (so a stray anti-aliased pixel does not count). Rows are counted from the clip's top.
const designPixelRows = async (page, clip) => {
  const shot = await page.screenshot({ clip });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = new OffscreenCanvas(img.width, img.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, img.width, img.height);
    let count = 0;
    let top = -1;
    let bottom = -1;
    let sample = '';
    for (let y = 0; y < img.height; y++) {
      let inRow = 0;
      for (let x = 0; x < img.width; x++) {
        const i = (y * img.width + x) * 4;
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        const teal = r < 70 && g - r > 80 && Math.abs(g - b) < 30;
        const red = r > 150 && g < 90 && b < 90;
        if (teal || red) {
          inRow++;
          if (!sample) sample = `${x},${y}: ${r} ${g} ${b}`;
        }
      }
      count += inRow;
      if (inRow >= 3) {
        if (top < 0) top = y;
        bottom = y;
      }
    }
    return { count, top, bottom, height: img.height, sample };
  }, shot.toString('base64'));
};

const intersects = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

// AC-89: a plot 120 m by 120 m with a 30 m road gets a Design B tower well over 150 m tall. After the camera frames it, the whole
// tower is in the map, so no design-coloured pixel touches the top rows of the map and the tower's top row is on screen. Checked
// on three screen sizes, each in its own page. The legend is hidden while the pixels are read, because its swatches use the design colours.
async function checkTallTowerFraming(browser) {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const label = `${viewport.width} x ${viewport.height}`;
    const page = await openApp(browser, viewport);
    await page.evaluate(
      ({ points }) => {
        const { dispatch } = window.__plotStudio;
        for (const point of points) dispatch({ type: 'addVertex', point });
        dispatch({ type: 'closePlot' });
        dispatch({ type: 'toggleRoadEdge', index: 0 });
        dispatch({ type: 'setRoadWidthText', edgeIndex: 0, text: '30' });
      },
      { points: metresLngLatRing([[-60, -60], [60, -60], [60, 60], [-60, 60]]) },
    );
    await page.waitForSelector('.design', { state: 'attached', timeout: 10_000 });
    const towerHeight = await eventually(
      () => page.evaluate(() => {
        const dt = [...document.querySelectorAll('#design-panel-B .facts dt')].find((el) => el.textContent.trim() === 'Height');
        return Number((dt?.nextElementSibling?.textContent ?? '').replace(/[^0-9.]/g, ''));
      }),
      (m) => m >= 150,
    );
    check(towerHeight >= 150, `Design B on a 120 m by 120 m plot is ${towerHeight} m tall, a tower of at least 150 m at ${label} (AC-89)`);
    await page.click('[data-action="show-B"]');
    await page.waitForFunction(() => document.querySelector('#design-panel-B')?.hidden === false, null, { timeout: 5_000 });
    await cameraSettled(page);
    await settle(page);
    await page.evaluate(() => {
      document.querySelector('.legend').style.visibility = 'hidden';
    });
    const mapBox = await page.locator('#map').boundingBox();
    // Read again until the camera has stopped and the tower is drawn, so a read taken mid-ease is not the one that is judged.
    const read = async () => ({
      moving: await page.evaluate(() => window.__plotStudio.map.isMoving()),
      ...(await designPixelRows(page, mapBox)),
    });
    // The map keeps at least 5% of its height clear above the tower's top.
    const clearRows = Math.round(mapBox.height * 0.05);
    const seen = await eventually(read, (r) => !r.moving && r.count > 500 && r.top >= clearRows, 15_000);
    check(seen.count > 500, `the tower is drawn in the map at ${label} (${seen.count} design-colour pixels) (AC-89)`);
    check(seen.top >= clearRows, `no design-colour pixels in the top ${clearRows} rows (5% of the map) of the map at ${label}; the tower's top is at row ${seen.top} of ${seen.height} (first design-colour pixel ${seen.sample}) (AC-89)`);
    check(seen.bottom >= 0 && seen.bottom < seen.height - 1, `the base of the design is above the bottom edge of the map at ${label} (row ${seen.bottom} of ${seen.height}) (AC-89)`);
    await page.evaluate(() => {
      document.querySelector('.legend').style.visibility = '';
    });
    const file = join(SHOT_DIR, `plot-studio-tower-${viewport.width}x${viewport.height}.png`);
    await page.screenshot({ path: file });
    console.log(`screenshot: ${file}`);
    await page.context().close();
  }
}

// AC-105: on the "Regular plot" example, widening the road makes the tower taller by 3 m or more, and 0.8 s after the width stops
// changing the camera reframes so the tower's top stays in the map. Dragging a plot corner afterwards leaves the camera alone.
async function checkReframeAfterWidthChange(browser) {
  const page = await openApp(browser, { width: 1440, height: 900 });
  await page.locator('[data-example="regular"]').click();
  await page.waitForSelector('.road-row input[type="text"]', { timeout: 10_000 });
  await page.waitForSelector('.design', { state: 'attached', timeout: 10_000 });
  await page.click('[data-action="show-B"]');
  await page.waitForFunction(() => document.querySelector('#design-panel-B')?.hidden === false, null, { timeout: 5_000 });
  await cameraSettled(page);
  const tallest = () =>
    page.evaluate(() => {
      const heightOf = (id) => {
        const dt = [...document.querySelectorAll(`#design-panel-${id} .facts dt`)].find((el) => el.textContent.trim() === 'Height');
        return Number((dt?.nextElementSibling?.textContent ?? '').replace(/[^0-9.]/g, ''));
      };
      return Math.max(heightOf('A'), heightOf('B'));
    });
  const before = await tallest();
  const cameraBefore = await camera(page);

  await page.fill('.road-row input[type="text"]', '30');
  const after = await eventually(tallest, (m) => Math.abs(m - before) >= 3, 10_000);
  check(Math.abs(after - before) >= 3, `widening the road from 12 m to 30 m moves the tallest design from ${before} m to ${after} m, by 3 m or more (AC-105)`);
  await page.waitForTimeout(1000);
  const cameraAfter = await eventually(() => camera(page), (c) => Math.abs(c.zoom - cameraBefore.zoom) > 0.01 || Math.abs(c.lat - cameraBefore.lat) > 1e-6 || Math.abs(c.lng - cameraBefore.lng) > 1e-6, 5_000);
  check(
    Math.abs(cameraAfter.zoom - cameraBefore.zoom) > 0.01 || Math.abs(cameraAfter.lat - cameraBefore.lat) > 1e-6 || Math.abs(cameraAfter.lng - cameraBefore.lng) > 1e-6,
    `the camera reframed after the road width settled (zoom ${cameraBefore.zoom.toFixed(2)} to ${cameraAfter.zoom.toFixed(2)}) (AC-105)`,
  );
  await cameraSettled(page);
  await settle(page);
  await page.evaluate(() => {
    document.querySelector('.legend').style.visibility = 'hidden';
  });
  const mapBox = await page.locator('#map').boundingBox();
  const clearRows = Math.round(mapBox.height * 0.05);
  const seen = await eventually(
    async () => ({ moving: await page.evaluate(() => window.__plotStudio.map.isMoving()), ...(await designPixelRows(page, mapBox)) }),
    (r) => !r.moving && r.count > 200 && r.top >= clearRows,
    15_000,
  );
  check(seen.count > 200 && seen.top >= clearRows, `the tower's top is in view after the reframe (first design-colour row ${seen.top} of ${seen.height}, ${seen.count} pixels) (AC-105)`);
  await page.evaluate(() => {
    document.querySelector('.legend').style.visibility = '';
  });

  // Dragging a corner never reframes, even though the result changes.
  const settledCamera = await camera(page);
  await page.evaluate(() => {
    const { dispatch, vertices } = window.__plotStudio;
    const [lng, lat] = vertices()[2];
    dispatch({ type: 'moveVertex', index: 2, point: [lng + 0.00005, lat + 0.00005] });
  });
  await page.waitForTimeout(1500);
  const afterDrag = await camera(page);
  check(
    Math.abs(afterDrag.zoom - settledCamera.zoom) < 1e-6 && Math.abs(afterDrag.lat - settledCamera.lat) < 1e-9 && Math.abs(afterDrag.lng - settledCamera.lng) < 1e-9,
    'dragging a plot corner does not move the camera (AC-105)',
  );
  await page.context().close();
}

// AC-105: the camera reframes only when a road width changes. Loading an example over a drawn plot, or opening a shared link, must
// not schedule a reframe. The check pans the map as soon as the load starts moving it, so any reframe that the load wrongly
// scheduled would fire, 0.8 s later, after the pan and put the camera back on the plot.
async function checkNoReframeOnLoad(browser) {
  const VIEWPORT = { width: 1440, height: 900 };
  const panAfterLoad = async (page, { waitUntilMoving }) => {
    if (waitUntilMoving) await page.waitForFunction(() => window.__plotStudio.map.isMoving(), null, { timeout: 10_000 });
    await page.evaluate(() => {
      const map = window.__plotStudio.map;
      const c = map.getCenter();
      map.jumpTo({ center: [c.lng + 0.004, c.lat] });
    });
    const panned = await camera(page);
    await page.waitForTimeout(1500);
    const later = await camera(page);
    return { panned, later };
  };

  const page = await openApp(browser, VIEWPORT);
  await page.locator('[data-example="regular"]').click();
  await page.waitForSelector('.design', { state: 'attached', timeout: 10_000 });
  await cameraSettled(page);
  await page.locator('[data-example="narrow"]').click();
  await page.waitForFunction(() => window.__plotStudio.roads().some((r) => r.widthM === 7), null, { timeout: 10_000 });
  const example = await panAfterLoad(page, { waitUntilMoving: true });
  check(
    Math.abs(example.later.lng - example.panned.lng) < 1e-7 && Math.abs(example.later.lat - example.panned.lat) < 1e-7,
    `loading the Narrow road example over a drawn plot does not reframe: the pan made as it loads is kept (AC-105)`,
  );
  await page.context().close();

  // The link's own camera move starts as soon as the plot is drawn, so the page is not waited on for its tiles first.
  const linked = await openApp(browser, VIEWPORT, linkFragment(P1, 'office', '0:12'), { waitForMap: false });
  await linked.waitForSelector('.design', { state: 'attached', timeout: 10_000 });
  const opened = await panAfterLoad(linked, { waitUntilMoving: false });
  check(
    Math.abs(opened.later.lng - opened.panned.lng) < 1e-7 && Math.abs(opened.later.lat - opened.panned.lat) < 1e-7,
    'opening a shared link does not reframe: the pan made as it loads is kept (AC-105)',
  );
  await linked.context().close();
}

// The open-space colour as the page draws it (OPEN_SPACE in src/render/colours.ts); this script cannot import the TypeScript.
const OPEN_SPACE_RGB = [176, 156, 122];

// AC-124, AC-126, AC-127: on the "Regular plot" example the ground the design leaves uncovered is drawn in the open-space colour,
// both design colours are drawn too, and the open space goes away on an earlier step. The legend is hidden while pixels are read,
// because its swatch uses the same colour; it is read separately for its entry and swatch.
async function checkOpenSpaceOnMap(browser) {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const label = `${viewport.width} x ${viewport.height}`;
    const page = await openApp(browser, viewport);
    await page.locator('[data-example="regular"]').click();
    await page.waitForSelector('.road-row input[type="text"]', { timeout: 10_000 });
    await page.waitForSelector('.design', { state: 'attached', timeout: 10_000 });
    await cameraSettled(page);
    await settle(page);
    const count = async (colour, tolerance) => {
      await page.evaluate(() => {
        document.querySelector('.legend').style.visibility = 'hidden';
      });
      const shot = await page.screenshot({ clip: await page.locator('#map').boundingBox() });
      await page.evaluate(() => {
        document.querySelector('.legend').style.visibility = '';
      });
      return page.evaluate(
        async ({ b64, colour, tolerance }) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await img.decode();
          const canvas = new OffscreenCanvas(img.width, img.height);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0);
          const { data } = ctx.getImageData(0, 0, img.width, img.height);
          let n = 0;
          for (let i = 0; i < data.length; i += 4)
            if (Math.abs(data[i] - colour[0]) <= tolerance && Math.abs(data[i + 1] - colour[1]) <= tolerance && Math.abs(data[i + 2] - colour[2]) <= tolerance) n++;
          return n;
        },
        { b64: shot.toString('base64'), colour, tolerance },
      );
    };
    const drawn = await eventually(() => count(OPEN_SPACE_RGB, 6), (n) => n > 400, 10_000);
    check(drawn > 400, `open space is drawn in the plot's uncovered ground at ${label} (${drawn} stone pixels) (AC-124)`);

    // The legend entry reads as specified and its swatch has the drawn colour (AC-90 is checked separately).
    const entry = await page.evaluate(() => {
      const item = [...document.querySelectorAll('.legend li')].find((li) => li.textContent.trim() === 'Open space (ground left uncovered)');
      const swatch = item?.querySelector('.swatch');
      return { found: Boolean(item), colour: swatch ? getComputedStyle(swatch).backgroundColor : '' };
    });
    check(entry.found, `the legend has the entry "Open space (ground left uncovered)" at ${label} (AC-127)`);
    check(entry.colour === `rgb(${OPEN_SPACE_RGB.join(', ')})`, `its swatch is ${entry.colour}, the colour drawn on the map (AC-127)`);
    const file = join(SHOT_DIR, `plot-studio-open-space-${viewport.width}x${viewport.height}.png`);
    await page.screenshot({ path: file });
    console.log(`screenshot: ${file}`);

    // On an earlier step the building is not drawn, and neither is the open space (AC-126).
    await page.click('#panel label.choice:has(input[value="plot"])');
    await page.waitForFunction(() => document.querySelector('#panel input[name="rule-step"]:checked')?.value === 'plot', null, { timeout: 5_000 });
    await settle(page);
    // A few map pixels happen to be near the colour, so "gone" means a small fraction of what was drawn.
    const early = await eventually(() => count(OPEN_SPACE_RGB, 6), (n) => n * 5 < drawn, 10_000);
    check(early * 5 < drawn, `no open space is drawn on the Plot step at ${label} (${early} stone pixels against ${drawn}) (AC-126)`);
    await page.context().close();
  }
}

// AC-90: at 360 x 640 and 390 x 844 the legend never overlaps the map credits box: closed, open, and with the credits opened too.
async function checkLegendClearOfCredits(browser) {
  for (const viewport of [{ width: 360, height: 640 }, { width: 390, height: 844 }]) {
    const label = `${viewport.width} x ${viewport.height}`;
    const page = await openApp(browser, viewport);
    await page.waitForSelector('.map-status.loading', { state: 'hidden', timeout: 30_000 });
    const boxes = async () => ({ legend: await page.locator('.legend').boundingBox(), credits: await page.locator('.maplibregl-ctrl-attrib').boundingBox() });
    const apart = (b) => b.legend !== null && b.credits !== null && b.legend.width > 0 && b.credits.width > 0 && !intersects(b.legend, b.credits);
    const closed = await eventually(boxes, apart);
    check(apart(closed), `the closed legend does not overlap the map credits at ${label} (AC-90)`);

    const toggle = page.locator('.legend-toggle');
    await toggle.click();
    await page.waitForFunction(() => document.querySelector('.legend-toggle')?.getAttribute('aria-expanded') === 'true' && document.querySelector('.legend ul')?.checkVisibility(), null, { timeout: 5_000 });
    const open = await eventually(boxes, apart);
    check(apart(open), `the open legend does not overlap the map credits at ${label} (AC-90)`);
    const openFile = join(SHOT_DIR, `plot-studio-legend-open-${viewport.width}x${viewport.height}.png`);
    await page.screenshot({ path: openFile });
    console.log(`screenshot: ${openFile}`);

    // The credits start open and fold away once the map is used, so put them in each state in turn.
    const creditsShown = () => page.evaluate(() => document.querySelector('.maplibregl-ctrl-attrib')?.classList.contains('maplibregl-compact-show') === true);
    for (const show of [true, false]) {
      if ((await creditsShown()) !== show) await page.locator('.maplibregl-ctrl-attrib-button').click();
      const shown = await eventually(creditsShown, (v) => v === show, 5_000);
      check(shown === show, `the map credits are ${show ? 'open' : 'folded'} at ${label} (AC-90)`);
      const withCredits = await eventually(boxes, apart);
      check(apart(withCredits), `the open legend does not overlap the ${show ? 'open' : 'folded'} map credits at ${label} (AC-90)`);
    }
    await page.context().close();
  }
}

// A link as the app writes it: version, building type, the points as little-endian 64-bit floats in base64url, the roads.
function linkFragment(points, buildingType, roads) {
  const bytes = Buffer.alloc(points.length * 16);
  points.forEach(([lng, lat], i) => {
    bytes.writeDoubleLE(lng, i * 16);
    bytes.writeDoubleLE(lat, i * 16 + 8);
  });
  return `#v=1&t=${buildingType}&p=${bytes.toString('base64url')}&r=${roads}`;
}

// The shareable link (AC-76 to AC-80): plot P1 with a 12 m road and the Office type is shared out of one browser context and
// opened in another, then damaged links are opened.
async function checkShareLink(browser) {
  const VIEWPORT = { width: 1440, height: 900 };
  const flat = (text) => text.replace(/\s+/g, ' ').replace(/\u00a0/g, ' ').trim();
  const OPEN_FAILED = 'This link could not be opened. Draw a plot to start.';
  const OPEN_FAILED_WITH_PLOT = 'This link could not be opened.';
  const results = async (p) => ({
    buildingType: await p.locator('#panel input[name="building-type"]:checked').getAttribute('value'),
    plotArea: flat(await p.locator('.step .facts dd').first().innerText()),
    roadWidth: await p.locator('.road-row input[type="text"]').inputValue(),
    roads: await p.evaluate(() => window.__plotStudio.roads().map(({ edgeIndex, widthM }) => ({ edgeIndex, widthM }))),
    // textContent also reads the card that is hidden; the first figure on a design card is its floor area.
    totalA: await p.evaluate(() => document.querySelector('#design-panel-A .facts dd')?.textContent.replace(/[^0-9.]/g, '') ?? ''),
    totalB: await p.evaluate(() => document.querySelector('#design-panel-B .facts dd')?.textContent.replace(/[^0-9.]/g, '') ?? ''),
  });
  const grant = (p) => p.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
  const addressHash = (p) => p.evaluate(() => window.location.hash);

  // The sharing page: P1, a 12 m road on edge 0, Office.
  const page = await openApp(browser, VIEWPORT);
  await grant(page);
  const historyBefore = await page.evaluate(() => window.history.length);
  await page.evaluate(
    ({ ring }) => {
      const { dispatch } = window.__plotStudio;
      ring.forEach((point) => dispatch({ type: 'addVertex', point }));
      dispatch({ type: 'closePlot' });
      dispatch({ type: 'toggleRoadEdge', index: 0 });
      dispatch({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
      dispatch({ type: 'setBuildingType', buildingType: 'office' });
    },
    { ring: P1 },
  );
  await page.waitForSelector('.design', { state: 'attached', timeout: 10_000 });
  const hash = await eventually(() => addressHash(page), (h) => h.includes('t=office') && h.includes('r=0:12'), 5_000);
  check(/^#v=1&t=office&p=[A-Za-z0-9_-]+&r=0:12$/.test(hash), `the address carries the plot, road width and building type once the plot is closed (${hash.length} characters of fragment) (AC-76)`);
  const pointBytes = Buffer.from(new URLSearchParams(hash.slice(1)).get('p') ?? '', 'base64url');
  check(pointBytes.length === 4 * 16, `the link holds the plot's four vertices (${pointBytes.length / 16}) (AC-76)`);
  check((await page.evaluate(() => window.location.search)) === '?test' && (await page.evaluate(() => window.history.length)) === historyBefore, 'updating the address keeps the ?test query and adds no history entries (AC-76)');
  const original = await results(page);
  check(original.buildingType === 'office' && /^2,00\d m²/.test(original.plotArea) && original.roadWidth === '12', `the sharing page shows Office, ${original.plotArea} and a 12 m road (AC-77)`);

  // A change shows up in the address: widening the road changes the link, and the link before it was valid.
  await page.locator('.road-row input[type="text"]').fill('10');
  const widened = await eventually(() => addressHash(page), (h) => h.includes('r=0:10'), 5_000);
  check(widened.includes('r=0:10') && widened !== hash, 'typing a different road width updates the address (AC-76)');
  await page.locator('.road-row input[type="text"]').fill('12');
  await eventually(() => addressHash(page), (h) => h === hash, 5_000);

  // AC-78: "Copy link" copies the address and says so.
  await page.click('[data-action="copy-link"]');
  const label = await eventually(() => page.locator('[data-action="copy-link"]').innerText(), (t) => t !== 'Copy link', 3_000);
  check(label === 'Link copied', `Copy link says "Link copied" (${JSON.stringify(label)}) (AC-78)`);
  let copied = null;
  try {
    copied = await page.evaluate(() => navigator.clipboard.readText());
  } catch (error) {
    skip(`AC-78: the clipboard could not be read back (${error.message}); the address bar was checked instead`);
  }
  if (copied !== null) check(copied === page.url() && copied.endsWith(hash), 'the clipboard holds the address, including the link fragment (AC-78)');

  // AC-77: the link opened in a fresh browser context (a private window) restores the same plot, road, width, type and results.
  const fresh = await openApp(browser, VIEWPORT, hash);
  await grant(fresh);
  await fresh.waitForSelector('.design', { state: 'attached', timeout: 15_000 });
  await cameraSettled(fresh);
  const restored = await results(fresh);
  check(JSON.stringify(restored) === JSON.stringify(original), `the link restores Office, the plot area, the 12 m road and both totals (A ${restored.totalA}, B ${restored.totalB} m²) (AC-77)`);
  check(!(await panelText(fresh)).includes(OPEN_FAILED), 'a good link shows no failure message (AC-77)');
  const view = await camera(fresh);
  check(Math.abs(view.lng - CENTRE[0]) < 5e-4 && Math.abs(view.lat - CENTRE[1]) < 5e-4 && view.zoom > 16, `the camera is on the restored plot (zoom ${view.zoom.toFixed(1)}) (AC-77)`);
  // Writing the link again from the restored state gives the same text: the vertices, edges and widths came back exactly.
  await fresh.click('[data-action="copy-link"]');
  check((await addressHash(fresh)) === hash, 'the restored plot writes back the same link: vertices, road edge, width and type are exact (AC-77)');
  await fresh.screenshot({ path: join(SHOT_DIR, 'plot-studio-shared-link.png') });

  // A link pasted into a tab that is already open (hashchange): clearing removes the fragment, pasting brings the plot back.
  await fresh.click('[data-action="clear"]');
  const cleared = await eventually(() => addressHash(fresh), (h) => h === '', 5_000);
  check(cleared === '' && (await fresh.evaluate(() => window.location.search)) === '?test', 'clearing the plot removes the link from the address and keeps ?test (AC-76)');
  await fresh.evaluate((fragment) => {
    window.location.hash = fragment;
  }, hash);
  await fresh.waitForSelector('.design', { state: 'attached', timeout: 15_000 });
  check(JSON.stringify(await results(fresh)) === JSON.stringify(original), 'a link pasted into an open tab loads the plot the same way (AC-77)');
  // AC-80: a damaged link pasted into a tab that already shows a plot keeps the plot, and the message leaves out "Draw a plot to start."
  // The page writes the loaded plot's link back to the address after a short delay (300 ms); let that happen first, or it can land
  // between the paste and the page reading it and hide the paste.
  await fresh.waitForTimeout(600);
  const errorsBeforePaste = consoleErrors.length;
  await fresh.evaluate(() => {
    window.location.hash = '#v=1&t=office&p=AAAA&r=0:12';
  });
  const keptMessage = await eventually(() => fresh.locator('#panel .callout.notice').allInnerTexts(), (texts) => texts.length > 0, 5_000);
  check(keptMessage.length === 1 && flat(keptMessage[0]) === OPEN_FAILED_WITH_PLOT, `a damaged link pasted over a plot says "${OPEN_FAILED_WITH_PLOT}" and nothing about drawing (${JSON.stringify(keptMessage)}) (AC-80)`);
  check(JSON.stringify(await results(fresh)) === JSON.stringify(original), 'the plot, road, width, type and results stay as they were after the damaged link (AC-80)');
  check((await eventually(() => addressHash(fresh), (h) => h === hash, 5_000)) === hash, 'the address goes back to the link of the plot that is still shown (AC-80)');
  check(consoleErrors.length === errorsBeforePaste, 'no console or page error from the damaged link (AC-80)');

  // AC-108: a link for a different plot pasted into the same tab closes every rule Details the user had opened.
  const openDetails = () => fresh.locator('#panel details.rule-details[open]').count();
  await fresh.locator('.rule .rule-details summary').nth(2).click();
  check((await openDetails()) === 1, 'a rule Details is open before another plot link is pasted (AC-108)');
  const otherPlot = linkFragment([[-25, -25], [25, -25], [25, 25], [-25, 25]].map(metresToLngLat), 'condominium', '0:12');
  await fresh.evaluate((fragment) => {
    window.location.hash = fragment;
  }, otherPlot);
  const other = await eventually(() => fresh.locator('.step .facts dd').first().innerText().then(flat), (area) => area !== original.plotArea, 5_000);
  check(/^2,50\d m²/.test(other), `the pasted link shows the other plot (${other}) (AC-108)`);
  check((await fresh.locator('#panel .rule .rule-details').count()) > 0 && (await openDetails()) === 0, 'after the other plot link is pasted, no rule Details is open (AC-108)');
  await page.context().close();
  await fresh.context().close();

  // AC-80: links that cannot be used open the empty start state with the message and no error. One is not a link at all; the
  // other is a plot whose edges cross, which only the rules engine can tell.
  const bowtie = linkFragment([[-20, -25], [20, 25], [20, -25], [-20, 25]].map(metresToLngLat), 'condominium', '');
  for (const [name, fragment] of [['text that is not a link', '#v=1&t=office&p=AAAA&r=0:12'], ['a plot whose edges cross', bowtie]]) {
    const errorsBefore = consoleErrors.length;
    const bad = await openApp(browser, VIEWPORT, fragment);
    const message = await eventually(() => bad.locator('#panel .callout.notice').allInnerTexts(), (texts) => texts.length > 0, 5_000);
    check(message.length === 1 && flat(message[0]) === OPEN_FAILED, `${name}: the message "${OPEN_FAILED}" is shown (${JSON.stringify(message)}) (AC-80)`);
    check((await panelText(bad)).includes('Draw your plot') && (await bad.locator('.design').count()) === 0, `${name}: the empty start state is shown, with no results (AC-80)`);
    const left = await eventually(() => addressHash(bad), (h) => h === '', 5_000);
    check(left === '', `${name}: the damaged fragment is removed from the address (AC-80)`);
    check(consoleErrors.length === errorsBefore, `${name}: no console or page error (AC-80)`);
    await bad.screenshot({ path: join(SHOT_DIR, 'plot-studio-link-failed.png') });
    await bad.context().close();
  }
}

// The page never scrolls: only the panel does. Visually hidden text (the floor table caption, the link announcer) used to sit
// outside the panel's clip and stretch the document into a blank page below it. Also checks that the label change on "Copy link"
// moves nothing, that a damaged link's notice is above the start prompt, and that control borders reach 3:1 contrast.
async function checkPageContainedAndPanelLayout(browser) {
  const pageExtent = (page) => page.evaluate(() => ({ scrollHeight: document.documentElement.scrollHeight, innerHeight: window.innerHeight, scrollY: window.scrollY }));
  const contained = (e) => e.scrollHeight <= e.innerHeight + 1 && e.scrollY === 0;
  const show = (e) => `scrollHeight ${e.scrollHeight}, innerHeight ${e.innerHeight}, scrollY ${e.scrollY}`;
  const box = (page, selector) => page.locator(selector).boundingBox();
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const label = `${viewport.width} x ${viewport.height}`;
    const tag = `${viewport.width}x${viewport.height}`;
    const page = await openApp(browser, viewport);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
    await page.evaluate(
      ({ ring }) => {
        const { dispatch } = window.__plotStudio;
        ring.forEach((point) => dispatch({ type: 'addVertex', point }));
        dispatch({ type: 'closePlot' });
        dispatch({ type: 'toggleRoadEdge', index: 0 });
        dispatch({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
      },
      { ring: P1 },
    );
    await page.waitForSelector('.design', { state: 'attached', timeout: 10_000 });
    const shown = await eventually(() => pageExtent(page), contained, 5_000);
    check(contained(shown), `${label}: with results shown the page is no taller than the window (${show(shown)})`);

    // Open the floor table (its caption is visually hidden text) and scroll the panel to its end; the page must not follow.
    await page.evaluate(() => document.querySelectorAll('.floors').forEach((d) => (d.open = true)));
    await page.evaluate(() => {
      const panel = document.getElementById('panel');
      panel.scrollTop = panel.scrollHeight;
    });
    const panelScrolled = await page.evaluate(() => {
      const panel = document.getElementById('panel');
      return { top: panel.scrollTop, room: panel.scrollHeight - panel.clientHeight };
    });
    check(panelScrolled.room > 0 && panelScrolled.top > 0, `${label}: the panel scrolls on its own (${panelScrolled.top} of ${panelScrolled.room} px)`);
    await page.mouse.wheel(0, 5000);
    const atEnd = await eventually(() => pageExtent(page), contained, 5_000);
    check(contained(atEnd), `${label}: with the panel scrolled to its end the page is still no taller than the window and has not scrolled (${show(atEnd)})`);
    await page.screenshot({ path: join(SHOT_DIR, `plot-studio-panel-end-${tag}.png`) });

    // Pressing "Copy link" changes its label; the buttons beside it stay where they are. The announcer must still be in the
    // accessibility tree and say what happened.
    await page.evaluate(() => {
      document.getElementById('panel').scrollTop = 0;
    });
    // AC-100: each design tab is one line tall (its height is its padding, borders and one line of text), at 1440 and at 390.
    const tabs = await page.evaluate(() =>
      [...document.querySelectorAll('[role="tab"]')].map((tab) => {
        const style = getComputedStyle(tab);
        const chrome = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((sum, key) => sum + parseFloat(style[key]), 0);
        const line = style.lineHeight === 'normal' ? parseFloat(style.fontSize) * 1.5 : parseFloat(style.lineHeight);
        return { text: tab.textContent, height: tab.getBoundingClientRect().height, oneLine: Math.max(line + chrome, parseFloat(style.minHeight) || 0) };
      }),
    );
    check(
      tabs.length === 2 && tabs[0].text === 'A · Mid-rise slab' && tabs[1].text === 'B · Tower' && tabs.every((t) => t.height <= t.oneLine + 1),
      `${label}: the design tabs read ${JSON.stringify(tabs.map((t) => t.text))} and each is one line tall (${JSON.stringify(tabs.map((t) => Math.round(t.height)))} px, one line ${Math.round(tabs[0].oneLine)} px) (AC-100)`,
    );
    if (viewport.width === 390) {
      await page.locator('[role="tablist"]').scrollIntoViewIfNeeded();
      const tabShot = join(SHOT_DIR, 'plot-studio-design-tabs-390x844.png');
      await page.screenshot({ path: tabShot });
      console.log(`screenshot: ${tabShot}`);
      await page.evaluate(() => {
        document.getElementById('panel').scrollTop = 0;
      });
    }
    const cardHeads = await page.locator('.design h3').allInnerTexts();
    check(cardHeads.length === 2 && cardHeads.every((t) => /^Design [AB]: /.test(t)), `${label}: the design card headings keep the full names (${JSON.stringify(cardHeads)}) (AC-100)`);
    const before = { clear: await box(page, '[data-action="clear"]'), copy: await box(page, '[data-action="copy-link"]') };
    const recentreBox = await box(page, '[data-action="recentre"]');
    if (viewport.width === 1440) {
      const tops = [recentreBox.y, before.copy.y, before.clear.y];
      check(tops.every((y) => Math.abs(y - tops[0]) < 1), `${label}: Recentre on plot, Copy link and Clear plot sit on one row (tops ${JSON.stringify(tops.map(Math.round))}) (AC-101)`);
    } else {
      const wide = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
      check(wide.scrollWidth <= wide.innerWidth, `${label}: the page has no horizontal scroll (${wide.scrollWidth} of ${wide.innerWidth} px) (AC-101)`);
      check([recentreBox, before.copy, before.clear].every((b) => b.height >= 44), `${label}: the plot action buttons are at least 44 px tall (AC-101)`);
    }
    await page.click('[data-action="copy-link"]');
    const announced = await eventually(() => page.locator('#panel p[role="status"]:not(:empty)').allInnerTexts(), (t) => t.includes('Link copied'), 3_000);
    const after = { clear: await box(page, '[data-action="clear"]'), copy: await box(page, '[data-action="copy-link"]') };
    check(announced.includes('Link copied'), `${label}: the link announcer says "Link copied" (${JSON.stringify(announced)})`);
    check(
      before.clear.x === after.clear.x && before.clear.y === after.clear.y && before.copy.width === after.copy.width,
      `${label}: "Link copied" does not move the Clear plot button or resize Copy link (Clear plot x ${before.clear.x} to ${after.clear.x}, Copy link width ${before.copy.width} to ${after.copy.width})`,
    );
    await page.screenshot({ path: join(SHOT_DIR, `plot-studio-copy-link-${tag}.png`) });

    // Border contrast of the controls (WCAG 1.4.11): the road width box on white, a choice button and a stepper step on paper.
    if (viewport.width === 1440) {
      // Stepping back to the first step leaves the later ones in their plain, not yet applied look.
      await page.locator('.step-choice').first().click();
      await eventually(() => page.locator('.step-choice:not(.is-applied)').count(), (n) => n > 0, 5_000);
      // The border colour eases over a moment when a step stops being applied; read it once it has settled.
      const stepBorder = () => page.evaluate(() => getComputedStyle(document.querySelector('.step-choice:not(.is-applied) .choice-face')).borderTopColor);
      const inputBorder = () => page.evaluate(() => getComputedStyle(document.querySelector('.road-row input[type="text"]')).borderTopColor);
      const plain = await inputBorder();
      await eventually(stepBorder, (colour) => colour === plain, 3_000);
      const ratios = await page.evaluate(() => {
        const parse = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
        const lum = (rgb) => {
          const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const ratio = (a, b) => {
          const [hi, lo] = [lum(parse(a)), lum(parse(b))].sort((x, y) => y - x);
          return (hi + 0.05) / (lo + 0.05);
        };
        const read = (selector, against) => {
          const el = document.querySelector(selector);
          const border = getComputedStyle(el).borderTopColor;
          const behind = against === 'page' ? getComputedStyle(document.body).backgroundColor : getComputedStyle(el).backgroundColor;
          return { selector, border, ratio: ratio(border, behind) };
        };
        return [
          read('.road-row input[type="text"]', 'self'),
          read('.road-row input[type="text"]', 'page'),
          read('.building-type .choice-input:not(:checked) + .choice-face', 'page'),
          read('.step-choice:not(.is-applied) .choice-face', 'page'),
        ];
      });
      for (const r of ratios) check(r.ratio >= 3, `control border ${r.selector} ${r.border} has ${r.ratio.toFixed(2)}:1 contrast against its background (3:1 needed)`);
    }
    await page.context().close();

    // A damaged link on a fresh page: the notice is above "Draw your plot", inside the visible part of the panel.
    const bad = await openApp(browser, viewport, '#v=1&t=office&p=AAAA&r=0:12');
    await eventually(() => bad.locator('#panel .callout.notice').count(), (n) => n > 0, 5_000);
    const notice = await box(bad, '#panel .callout.notice');
    const heading = await box(bad, '#panel .step h2');
    const panelBox = await box(bad, '#panel');
    check(notice !== null && heading !== null && notice.y + notice.height <= heading.y, `${label}: the damaged-link notice sits above the "Draw your plot" heading (notice bottom ${notice && notice.y + notice.height}, heading top ${heading && heading.y})`);
    check(notice !== null && notice.y + notice.height <= panelBox.y + panelBox.height, `${label}: the damaged-link notice is inside the visible part of the panel`);
    await bad.screenshot({ path: join(SHOT_DIR, `plot-studio-damaged-link-${tag}.png`) });
    await bad.context().close();
  }
}

// Metres from the map centre to longitude and latitude, for plots drawn through the test hook.
const metresLngLatRing = (points) => points.map(metresToLngLat);

async function main() {
  const server = await startPreview();
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await openApp(browser, { width: 1440, height: 900 });
    check(true, 'map loaded');
    // The "Loading map…" notice goes away once the map is idle, and no failure notice is up.
    await page.waitForSelector('.map-status.loading', { state: 'hidden', timeout: 30_000 });
    check((await page.locator('.map-status.failed').isVisible()) === false, 'no map failure notice once the map has loaded');
    check((await panelText(page)).includes('Draw your plot'), 'panel prompts to draw a plot before anything is drawn');
    // AC-91: Chrome reports a mouse, so the "needs a mouse or touch screen" hint is not shown. The pointer query is read too, so this cannot pass on a browser that reports no pointer.
    const anyPointer = await page.evaluate(() => ({ fine: matchMedia('(any-pointer: fine)').matches, none: matchMedia('(any-pointer: none)').matches }));
    check(anyPointer.fine && !anyPointer.none, 'the browser reports a fine pointer and not "no pointer" (AC-91)');
    check(!(await panelText(page)).includes('Drawing needs a mouse or touch screen.'), 'the drawing hint is hidden when a mouse is present (AC-91)');
    check((await page.locator('.legend').innerText()).includes('Zone ย.10-7 (approx.)'), 'legend labels the zone outline as approximate');
    check(/Condominium/.test(await panelText(page)), 'building type reads Condominium');

    // AC-01: the app loads on its own origin with no sign-in form and no access refusal from the app or its tiles.
    check(new URL(page.url()).origin === new URL(BASE).origin, 'the app stays on its own origin, with no redirect (AC-01)');
    check((await page.locator('input[type="password"]').count()) === 0, 'no sign-in form is shown (AC-01)');

    // AC-02: the map opens at the configured centre inside the zone, on OpenFreeMap tiles, with 3D building extrusions.
    const opening = await camera(page);
    check(Math.abs(opening.lng - START_CENTRE[0]) < 1e-5 && Math.abs(opening.lat - START_CENTRE[1]) < 1e-5, 'the map opens on the centroid of the ย.10-7 outline (AC-02)');
    const inView = await zonePointsInView(page);
    check(inView === ZONE.length, `the whole zone outline is in view at the start (${inView} of ${ZONE.length} points) (AC-02)`);
    await page.screenshot({ path: SHOT_START });
    console.log(`screenshot: ${SHOT_START}`);
    const sourceUrls = await page.evaluate(() => Object.values(window.__plotStudio.map.getStyle().sources).map((s) => s.url ?? ''));
    check(sourceUrls.some((u) => u.includes('openfreemap.org')), 'the basemap uses OpenFreeMap tiles (AC-02)');
    const buildingType = await page.evaluate(() => window.__plotStudio.map.getLayer('building-3d')?.type ?? null);
    check(buildingType === 'fill-extrusion', 'buildings are 3D extrusions (AC-02)');

    // AC-26: the camera can be zoomed with the wheel, panned by dragging and orbited with a right-button drag.
    const mapBox = await page.locator('#map').boundingBox();
    const mapMid = [mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2];
    await page.mouse.move(...mapMid);
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(1000);
    const zoomed = await camera(page);
    check(zoomed.zoom > opening.zoom + 0.2, `the wheel zooms the 3D view (${opening.zoom.toFixed(2)} to ${zoomed.zoom.toFixed(2)}) (AC-26)`);
    await page.mouse.move(mapMid[0] + 150, mapMid[1]);
    await page.mouse.down();
    await page.mouse.move(mapMid[0] - 150, mapMid[1], { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(1000);
    const panned = await camera(page);
    check(Math.abs(panned.lng - zoomed.lng) > 1e-6 || Math.abs(panned.lat - zoomed.lat) > 1e-6, 'dragging pans the view (AC-26)');
    await page.mouse.move(...mapMid);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(mapMid[0] + 160, mapMid[1], { steps: 12 });
    await page.mouse.up({ button: 'right' });
    await page.waitForTimeout(1000);
    const orbited = await camera(page);
    check(Math.abs(orbited.bearing - panned.bearing) > 5 || Math.abs(orbited.pitch - panned.pitch) > 2, 'a right-button drag orbits the view (AC-26)');

    // Plot P1 and a 12 m road through the test hook.
    await page.evaluate(
      ({ points }) => {
        const { dispatch, map } = window.__plotStudio;
        map.jumpTo({ center: [100.5635, 13.7295], zoom: 18.2, pitch: 60, bearing: -20 });
        for (const point of points) dispatch({ type: 'addVertex', point });
        dispatch({ type: 'closePlot' });
      },
      { points: P1 },
    );
    // The live map may suggest an edge on closing; either prompt asks for a road edge or its width, and no designs show yet.
    await page.waitForFunction(() => /Click the plot edge that faces the road|Suggested road edge/.test(document.querySelector('#panel')?.innerText ?? ''), null, { timeout: 10_000 });
    check(true, 'closed plot without a road width asks for the road edge or its width (AC-08, AC-60)');
    // Closing the plot eases the camera to it: centred, tilted to 55 degrees, bearing kept, close enough to work on.
    await cameraSettled(page);
    const framed = await camera(page);
    check(Math.abs(framed.lng - CENTRE[0]) < 1e-4 && Math.abs(framed.lat - CENTRE[1]) < 1e-4, 'closing the plot centres the camera on it');
    check(Math.abs(framed.pitch - 55) < 0.5 && Math.abs(framed.bearing - -20) < 0.5, `the camera tilts to 55 degrees and keeps the bearing (${framed.pitch.toFixed(1)}, ${framed.bearing.toFixed(1)})`);
    check(framed.zoom >= 16.5 && framed.zoom <= 18.5, `the camera zooms to the plot (zoom ${framed.zoom.toFixed(2)})`);
    check(!(await panelText(page)).includes('Concept designs'), 'no designs are shown before a road is chosen (AC-08)');
    const tealBefore = await tealPixels(page, await plotScreenBox(page, P1));

    await page.evaluate(() => {
      const { dispatch } = window.__plotStudio;
      dispatch({ type: 'toggleRoadEdge', index: 0 });
      dispatch({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    });
    await page.waitForSelector('.design', { timeout: 10_000 });
    // The first accepted road width eases the camera again, this time to fit the tallest design.
    await cameraSettled(page);
    await settle(page);
    const withDesign = await camera(page);
    check(withDesign.zoom >= 17 && withDesign.zoom <= 18.5 && withDesign.zoom <= framed.zoom + 1e-6, `the camera pulls back to fit the tallest design (zoom ${framed.zoom.toFixed(2)} to ${withDesign.zoom.toFixed(2)})`);
    const text = await panelText(page);
    check(/2,00\d\s*m²|1,99\d\s*m²/.test(text), 'plot area reads about 2,000 m² (AC-03)');
    check(/16,000\s*m²/.test(text), 'panel shows the 16,000 m² floor-area limit (AC-13)');
    check(text.includes('Design A') && text.includes('Design B'), 'both designs are listed (AC-28)');
    check((await page.locator('.design').count()) === 2, 'two design cards with checklists');
    check((await page.locator('.design .check').count()) > 4, 'checklists have lines with pass or fail');
    check((await page.locator('.road-row input[type="text"]').count()) === 1, 'a road-width input is shown for the chosen edge (AC-09)');

    // Real buildings under the plot are hidden while it is drawn (AC-26) and that follows a vertex move (AC-37).
    const underP1 = await buildingsTouching(page, P1);
    check(underP1.layer !== null, 'the style has a 3D building layer to cut');
    // AC-103: shop and point-of-interest layers are hidden; street names, transit lines and the zone outline stay.
    const layers = await page.evaluate(() => {
      const { map } = window.__plotStudio;
      return map.getStyle().layers.map((layer) => ({ id: layer.id, sourceLayer: layer['source-layer'] ?? null, visible: map.getLayoutProperty(layer.id, 'visibility') !== 'none' }));
    });
    const poiLayers = layers.filter((layer) => layer.sourceLayer === 'poi');
    const visiblePoi = poiLayers.filter((layer) => layer.visible).map((layer) => layer.id);
    check(poiLayers.length > 0 && visiblePoi.length === 0, `no visible map layer has the source layer poi (${poiLayers.length} poi layers, visible: ${JSON.stringify(visiblePoi)}) (AC-103)`);
    const visibleNames = layers.filter((layer) => layer.visible && /name/.test(layer.sourceLayer ?? '')).length;
    const zoneVisible = await page.evaluate(() => window.__plotStudio.map.getStyle().layers.filter((layer) => /zone/.test(layer.id)).every((layer) => window.__plotStudio.map.getLayoutProperty(layer.id, 'visibility') !== 'none'));
    check(visibleNames > 0 && zoneVisible, `street name layers stay visible (${visibleNames}) and so does the zone outline (AC-103)`);
    check(underP1.source > 0, `P1 sits over real buildings in the map data (${underP1.source} touching)`);
    await page.waitForFunction(() => window.__plotStudio.map.loaded(), null, { timeout: 15_000 });
    const renderedUnderP1 = await eventually(() => buildingsTouching(page, P1), (b) => b.rendered === 0);
    check(renderedUnderP1.rendered === 0, 'no real building is drawn inside the closed plot (AC-26)');
    const tealAfter = await eventually(async () => tealPixels(page, await plotScreenBox(page, P1)), (n) => n - tealBefore > 300);
    check(tealAfter - tealBefore > 300, `the passing design is drawn over the plot once a road is chosen (+${tealAfter - tealBefore} teal pixels) (AC-26)`);
    await page.screenshot({ path: SHOT });
    console.log(`screenshot: ${SHOT}`);

    // Switching the design keeps working and an invalid width keeps the previous results (AC-10).
    // Design tabs: only the selected design's card shows, and a one-line verdict per design stays under the tabs.
    check((await page.locator('[role="tablist"] [role="tab"]').count()) === 2, 'the two designs are tabs in a tablist');
    check((await page.locator('#design-tab-A').getAttribute('aria-selected')) === 'true', 'Design A is the selected tab at first');
    check((await page.locator('#design-panel-A').isVisible()) && !(await page.locator('#design-panel-B').isVisible()), 'only the selected design shows its card');
    const verdictLines = await page.locator('.verdict').allInnerTexts();
    check(verdictLines.length === 2 && verdictLines[0].startsWith('Design A') && verdictLines[1].startsWith('Design B'), `each design has a verdict line under the tabs (${verdictLines.join(' | ')})`);
    // The tabs, their tab-order values and the cards follow the store on the next frame, so every read below polls.
    const tabState = async () => ({
      selectedA: await page.locator('#design-tab-A').getAttribute('aria-selected'),
      selectedB: await page.locator('#design-tab-B').getAttribute('aria-selected'),
      tabindexA: await page.locator('#design-tab-A').getAttribute('tabindex'),
      tabindexB: await page.locator('#design-tab-B').getAttribute('tabindex'),
      cardA: await page.locator('#design-panel-A').isVisible(),
      cardB: await page.locator('#design-panel-B').isVisible(),
    });
    await page.click('[data-action="show-B"]');
    const afterClickB = await eventually(tabState, (t) => t.selectedB === 'true' && t.cardB && !t.cardA);
    check(afterClickB.selectedB === 'true', 'the design tabs switch to Design B');
    check(afterClickB.cardB && !afterClickB.cardA, 'Design B shows its card and Design A hides its own');
    await page.locator('#design-tab-B').focus();
    await page.keyboard.press('Home');
    await page.waitForFunction(() => document.activeElement?.id === 'design-tab-A' && document.activeElement.getAttribute('aria-selected') === 'true', null, { timeout: 5_000 });
    check(true, 'Home selects and focuses the first design tab');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.activeElement?.id === 'design-tab-B' && document.activeElement.getAttribute('aria-selected') === 'true', null, { timeout: 5_000 });
    check(true, 'the right arrow selects and focuses the next design tab');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.activeElement?.id === 'design-tab-A', null, { timeout: 5_000 });
    await page.keyboard.press('End');
    await page.waitForFunction(() => document.activeElement?.id === 'design-tab-B', null, { timeout: 5_000 });
    check(true, 'the arrows wrap round and End selects the last tab');
    // Focus moves at once but the tab-order values change on the next frame, so wait for them rather than reading once.
    const finalTabs = await eventually(tabState, (t) => t.selectedB === 'true' && t.selectedA === 'false' && t.tabindexA === '-1' && t.tabindexB === '0');
    check(finalTabs.tabindexA === '-1' && finalTabs.tabindexB === '0', `only the selected tab is in the tab order (A ${finalTabs.tabindexA}, B ${finalTabs.tabindexB})`);
    await settle(page);
    await page.screenshot({ path: SHOT_DESIGN_B });
    console.log(`screenshot: ${SHOT_DESIGN_B}`);
    await page.fill('.road-row input[type="text"]', 'abc');
    // The panel redraws on the next animation frame, so wait for the message instead of reading it at once.
    await page.waitForSelector('.field-error', { timeout: 5_000 });
    check((await page.locator('.field-error').innerText()).length > 0, 'a bad road width shows a message (AC-10)');
    check((await page.locator('.design').count()) === 2, 'previous results stay while the width is invalid (AC-10)');
    await page.fill('.road-row input[type="text"]', '12');

    // Drag a vertex through the hook, as the editor would: results update without a reload (AC-37). The panel is first
    // allowed to settle on the corrected width, so the change waited for below can only come from the vertex move.
    await page.waitForFunction(() => document.querySelector('.field-error')?.hidden !== false, null, { timeout: 10_000 });
    const plotAreaRow = () => page.evaluate(() => (document.querySelector('.step .facts dd')?.innerText ?? '').replace(/\s+/g, ' ').trim());
    const areaWas = await eventually(plotAreaRow, (t) => /^[\d,.]+ m/.test(t));
    await page.evaluate(
      ({ point }) => window.__plotStudio.dispatch({ type: 'moveVertex', index: 2, point }),
      { point: metresToLngLat([30, 25]) },
    );
    const areaMoved = await eventually(plotAreaRow, (t) => /^[\d,.]+ m/.test(t) && t !== areaWas);
    check(areaMoved !== areaWas, `moving a vertex updates the panel ("${areaWas}" to "${areaMoved}") (AC-37)`);
    const P1_MOVED = [P1[0], P1[1], metresToLngLat([30, 25]), P1[3]];
    await page.waitForFunction(() => window.__plotStudio.map.loaded(), null, { timeout: 15_000 });
    const renderedUnderMoved = await eventually(() => buildingsTouching(page, P1_MOVED), (b) => b.rendered === 0);
    check(renderedUnderMoved.rendered === 0, 'buildings are cut again for the moved plot outline (AC-37)');

    // Real mouse clicks: clear, then draw four corners, close on the first, click an edge, type a width.
    await page.click('[data-action="clear"]');
    await page.waitForFunction(() => document.querySelector('#panel')?.innerText.includes('Draw your plot'), null, { timeout: 10_000 });
    await page.waitForFunction(() => window.__plotStudio.map.loaded(), null, { timeout: 15_000 });
    const afterClear = await eventually(() => buildingsTouching(page, P1), (b) => b.rendered > 0);
    check(afterClear.rendered > 0, `the buildings return after the plot is cleared (${afterClear.rendered} drawn)`);
    const corners = await page.evaluate(
      ({ points }) => {
        const { map } = window.__plotStudio;
        return points.map((p) => map.project(p)).map((p) => ({ x: p.x, y: p.y }));
      },
      { points: P1 },
    );
    const box = await page.locator('#map').boundingBox();
    const at = (p) => [box.x + p.x, box.y + p.y];
    for (const corner of corners) {
      await page.mouse.click(...at(corner));
      await page.waitForTimeout(150);
    }
    // While the ring is open a dashed line follows the pointer, and a hint marks the first corner when a click would close it.
    // deck.gl draws into the map canvas, so these are checked on screenshot pixels: what changes, and the colours that appear.
    const shotOf = (clip) => page.screenshot({ clip });
    const pixels = (shots, colour, tolerance) =>
      page.evaluate(
        async ({ shots, colour, tolerance }) => {
          const counts = [];
          for (const b64 of shots) {
            const img = new Image();
            img.src = `data:image/png;base64,${b64}`;
            await img.decode();
            const canvas = new OffscreenCanvas(img.width, img.height);
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0);
            const { data } = ctx.getImageData(0, 0, img.width, img.height);
            let n = 0;
            for (let i = 0; i < data.length; i += 4)
              if (Math.abs(data[i] - colour[0]) <= tolerance && Math.abs(data[i + 1] - colour[1]) <= tolerance && Math.abs(data[i + 2] - colour[2]) <= tolerance) n++;
            counts.push(n);
          }
          return counts;
        },
        { shots: shots.map((b) => b.toString('base64')), colour, tolerance },
      );
    const around = (p, pad) => {
      const [x, y] = at(p);
      return { x: Math.max(0, x - pad), y: Math.max(0, y - pad), width: pad * 2, height: pad * 2 };
    };
    const lineArea = (() => {
      const [x1, y1] = at(corners[3]);
      const [x2, y2] = at(corners[0]);
      const x = Math.max(0, Math.min(x1, x2) - 20);
      const y = Math.max(0, Math.min(y1, y2) - 20);
      return { x, y, width: Math.abs(x1 - x2) + 40, height: Math.abs(y1 - y2) + 40 };
    })();
    const corner0Area = { x: Math.max(0, at(corners[0])[0] - 30), y: Math.max(0, at(corners[0])[1] - 50), width: 200, height: 90 };
    const NAVY = [30, 41, 59];
    const YELLOW = [250, 204, 21];
    await page.mouse.move(...at(corners[3]));
    await page.waitForTimeout(400);
    const lineBefore = await shotOf(lineArea);
    const ringBefore = await shotOf(corner0Area);
    const [navyBefore] = await pixels([ringBefore], NAVY, 12);
    const [yellowBefore] = await pixels([ringBefore], YELLOW, 14);
    const towardsCentre = { x: (corners[0].x + corners[2].x) / 2, y: (corners[0].y + corners[2].y) / 2 };
    await page.mouse.move(...at(towardsCentre), { steps: 4 });
    await page.waitForTimeout(400);
    const lineAfter = await shotOf(lineArea);
    const [whiteBefore, whiteAfter] = await pixels([lineBefore, lineAfter], [255, 255, 255], 0);
    check(whiteAfter - whiteBefore > 30, `a dashed preview line follows the pointer while the plot is open (+${whiteAfter - whiteBefore} white pixels)`);
    await page.mouse.move(...at(corners[0]), { steps: 6 });
    await page.waitForTimeout(400);
    const ringAfter = await shotOf(corner0Area);
    const [navyAfter] = await pixels([ringAfter], NAVY, 12);
    const [yellowAfter] = await pixels([ringAfter], YELLOW, 14);
    check(yellowAfter - yellowBefore > 30, `the first corner is ringed when a click would close the plot (+${yellowAfter - yellowBefore} ring pixels)`);
    check(navyAfter - navyBefore > 300, `the closing hint carries a label (+${navyAfter - navyBefore} label pixels)`);
    await page.screenshot({ path: SHOT_HINT });
    console.log(`screenshot: ${SHOT_HINT}`);
    await page.mouse.click(...at(corners[0]));
    await page.mouse.move(...at(towardsCentre), { steps: 4 });
    await page.waitForTimeout(400);
    const [yellowClosed] = await pixels([await shotOf(corner0Area)], YELLOW, 14);
    check(yellowClosed <= yellowBefore + 5, 'the preview and hint are gone once the plot is closed');
    await page.waitForFunction(() => /Click the plot edge that faces the road|Suggested road edge/.test(document.querySelector('#panel')?.innerText ?? ''), null, { timeout: 10_000 });
    check(true, 'clicking the map draws a plot and clicking the first corner closes it');
    // The camera eases to the closed plot, so the corners are projected again once it has stopped.
    await cameraSettled(page);
    const cornersNow = await page.evaluate(({ points }) => points.map((p) => window.__plotStudio.map.project(p)).map((p) => ({ x: p.x, y: p.y })), { points: P1 });
    const mid = { x: (cornersNow[0].x + cornersNow[1].x) / 2, y: (cornersNow[0].y + cornersNow[1].y) / 2 };
    // The map may have suggested an edge on closing. If it is the wanted edge (edge 0), its width box is already there and a click
    // would remove it, so the width is typed straight away; otherwise clicking the wanted edge replaces any suggestion (AC-62).
    const suggestedEdge = (await page.evaluate(() => window.__plotStudio.roads())).find((r) => r.suggested)?.edgeIndex ?? null;
    if (suggestedEdge === 0) {
      console.log('edge 0 was suggested from the map; typing its width instead of clicking it');
    } else {
      await page.mouse.move(...at(mid));
      await page.waitForTimeout(300);
      await page.mouse.click(...at(mid));
    }
    await page.waitForSelector('.road-row input[type="text"]', { timeout: 10_000 });
    const roadsAfterPick = await page.evaluate(() => window.__plotStudio.roads());
    check(roadsAfterPick.length === 1 && roadsAfterPick[0].edgeIndex === 0, 'the wanted plot edge is the road, by suggestion or by clicking it, and its width input is shown (AC-09, AC-62)');
    // Typing keeps the box focused: the panel must not rebuild or move it between keystrokes (AC-09).
    const roadInput = page.locator('.road-row input[type="text"]');
    await roadInput.click();
    await page.keyboard.type('12', { delay: 120 });
    // The chosen tab (B, left over from earlier) decides which card is visible, so wait for the cards to exist.
    await page.waitForSelector('.design', { state: 'attached', timeout: 10_000 });
    check((await roadInput.inputValue()) === '12', 'typing 12 slowly leaves 12 in the road-width box, not 1');
    check(await roadInput.evaluate((el) => document.activeElement === el), 'the road-width box keeps focus while typing');
    await page.waitForFunction(() => /Achieved 12\s*m\b/.test(document.querySelector('#panel').innerText), null, { timeout: 10_000 });
    check(true, 'the panel shows a 12 m road after typing 12');
    await page.keyboard.type('.5', { delay: 120 });
    check((await roadInput.inputValue()) === '12.5', 'typing 12.5 slowly leaves 12.5 in the box');
    check(await roadInput.evaluate((el) => document.activeElement === el && el.selectionStart === 4 && el.selectionEnd === 4), 'focus and the caret stay at the end of 12.5');
    await page.waitForFunction(() => /Achieved 12\.5\s*m\b/.test(document.querySelector('#panel').innerText), null, { timeout: 10_000 });
    check(true, 'the panel shows a 12.5 m road after typing 12.5');

    // Recentre on plot: pan away, press the button, and the camera comes back to the plot.
    await page.evaluate(() => window.__plotStudio.map.jumpTo({ center: [100.57, 13.735], zoom: 15 }));
    await page.click('[data-action="recentre"]');
    await cameraSettled(page);
    const recentred = await camera(page);
    // The plot sits a little below the middle of the map so the tower above it stays in view, so allow that offset.
    check(Math.abs(recentred.lng - CENTRE[0]) < 5e-4 && Math.abs(recentred.lat - CENTRE[1]) < 5e-4 && recentred.zoom > 16.5, 'Recentre on plot brings the camera back to the plot');

    await checkPanelStates(browser);
    await checkRoadSuggestion(browser);
    await checkExampleSites(browser);
    await checkResultsSummary(browser);
    await checkWhatIfLines(browser);
    await checkRoadWidthSlider(browser);
    await checkBuildingTypeAndThaiUnits(browser);
    await checkRuleStepper(browser);
    await checkShareLink(browser);
    await checkMapFailure(browser);
    await checkTileFailureAfterLoad(browser);
    await checkTileFailureNotice(browser);
    await checkEngineErrorRecovery(browser);
    await checkTallTowerFraming(browser);
    await checkReframeAfterWidthChange(browser);
    await checkNoReframeOnLoad(browser);
    await checkOpenSpaceOnMap(browser);
    await checkLegendClearOfCredits(browser);
    await checkPageContainedAndPanelLayout(browser);

    // Layout at phone width: no horizontal scroll.
    const phone = await openApp(browser, { width: 390, height: 844 });
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 0, 'no horizontal scroll at 390 px wide');
    await phone.waitForSelector('.map-status.loading', { state: 'hidden', timeout: 30_000 });
    const phoneInView = await zonePointsInView(phone);
    check(phoneInView === ZONE.length, `the whole zone outline is in view on a phone at the start (${phoneInView} of ${ZONE.length} points)`);
    // The legend is a closed "Legend" button on a phone and opens on a tap.
    const toggle = phone.locator('.legend-toggle');
    check((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'false' && !(await phone.locator('.legend ul').isVisible()), 'on a phone the legend starts closed behind a Legend button');
    check(((await toggle.boundingBox())?.height ?? 0) >= 44, 'the Legend button is at least 44 px tall');
    await phone.screenshot({ path: SHOT_MOBILE });
    console.log(`screenshot: ${SHOT_MOBILE}`);
    await toggle.click();
    check((await toggle.getAttribute('aria-expanded')) === 'true' && (await phone.locator('.legend ul').isVisible()), 'tapping Legend opens it');
    await toggle.click();
    check(!(await phone.locator('.legend ul').isVisible()), 'tapping Legend again closes it');
    const desktopLegend = await page.locator('.legend-toggle').isVisible();
    check(!desktopLegend && (await page.locator('.legend ul').isVisible()), 'on a desktop screen the legend list is always shown and has no toggle');
  } finally {
    await browser.close();
    server.kill();
  }

  check(accessRefusals.length === 0, `no 401 or 403 from the app or its tiles${accessRefusals.length ? `: ${accessRefusals.slice(0, 5).join(' | ')}` : ''} (AC-01)`);
  check(consoleErrors.length === 0, `no console errors${consoleErrors.length ? `: ${consoleErrors.join(' | ')}` : ''}`);
}

try {
  await main();
} catch (error) {
  console.error(error);
  failures.push(String(error));
}
if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
for (const message of skipped) console.warn(`skipped: ${message}`);
console.log(`\nbrowser check passed${skipped.length ? ` (${skipped.length} live-tile step(s) skipped)` : ''}`);
process.exit(0);
