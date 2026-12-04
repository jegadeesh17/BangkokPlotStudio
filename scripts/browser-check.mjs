// Headless Chrome check of the production bundle (run `npm run build` first).
// Starts `vite preview`, opens /?test, draws plot P1 with a 12 m road through the test hook, checks the panel and the console,
// then draws a second plot with real mouse clicks to exercise picking. Needs Google Chrome installed; no browser download.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const PORT = 4180;
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BASE = `http://localhost:${PORT}/`;
const SHOT = process.env.SCREENSHOT_PATH ?? join(tmpdir(), 'plot-studio.png');
const SHOT_HINT = join(tmpdir(), 'plot-studio-closing-hint.png');
const SHOT_MOBILE = join(tmpdir(), 'plot-studio-mobile.png');
const CENTRE = [100.5635, 13.7295];
const LOAD_TIMEOUT_MS = 60_000;

const failures = [];
const consoleErrors = [];
// Any 401 or 403 from the app or its tiles would mean a sign-in or access wall (AC-01).
const accessRefusals = [];
const check = (ok, message) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
};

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

async function openApp(browser, viewport) {
  const page = await browser.newPage({ viewport });
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`${m.text()} ${m.location().url ?? ''}`);
  });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.status() === 401 || r.status() === 403) accessRefusals.push(`${r.status()} ${r.url()}`);
  });
  await page.goto(`${BASE}?test`);
  await page.waitForFunction(() => window.__plotStudio, null, { timeout: 30_000 });
  // The live tile server is occasionally slow to answer; one reload is allowed before giving up.
  const mapLoaded = () => page.waitForFunction(() => window.__plotStudio.map.loaded(), null, { timeout: LOAD_TIMEOUT_MS, polling: 500 });
  try {
    await mapLoaded();
  } catch {
    console.log('map did not finish loading; reloading once');
    await page.reload();
    await page.waitForFunction(() => window.__plotStudio, null, { timeout: 30_000 });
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
    page.waitForFunction((t) => document.querySelector('#panel')?.innerText.includes(t), text, { timeout: 10_000 });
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
  check(/at least 100 m/.test(await panelText(page)), 'an 80 m2 plot is refused with the 100 m2 minimum (AC-06)');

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
  await page.waitForFunction(() => document.querySelectorAll('.road-row input').length === 2, null, { timeout: 10_000 });
  check((await count('.road-row')) === 2, 'two road edges each show a width input (AC-11)');

  // AC-21 and AC-31: every rule shows its limit and source; every checklist line shows values and a pass or fail badge.
  await page.waitForSelector('.rule', { timeout: 10_000 });
  const rules = page.locator('.rule');
  const ruleCount = await rules.count();
  const limits = await page.locator('.rule-limit').allInnerTexts();
  const sources = await page.locator('.rule-source').allInnerTexts();
  check(ruleCount >= 8 && limits.length === ruleCount && sources.length === ruleCount && [...limits, ...sources].every((t) => t.trim().length > 0),
    `each of ${ruleCount} rules shows a limit and a source (AC-21)`);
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

  await page.context().close();
}

// Metres from the map centre to longitude and latitude, for plots drawn through the test hook.
const metresLngLatRing = (points) => points.map(metresToLngLat);

async function main() {
  const server = await startPreview();
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await openApp(browser, { width: 1440, height: 900 });
    check(true, 'map loaded');
    check((await panelText(page)).includes('Draw your plot'), 'panel prompts to draw a plot before anything is drawn');
    check((await page.locator('.legend').innerText()).includes('approximate'), 'legend labels the zone outline as approximate');
    check(/Condominium/.test(await panelText(page)), 'building type reads Condominium');

    // AC-01: the app loads on its own origin with no sign-in form and no access refusal from the app or its tiles.
    check(new URL(page.url()).origin === new URL(BASE).origin, 'the app stays on its own origin, with no redirect (AC-01)');
    check((await page.locator('input[type="password"]').count()) === 0, 'no sign-in form is shown (AC-01)');

    // AC-02: the map opens at the configured centre inside the zone, on OpenFreeMap tiles, with 3D building extrusions.
    const opening = await camera(page);
    check(Math.abs(opening.lng - CENTRE[0]) < 1e-6 && Math.abs(opening.lat - CENTRE[1]) < 1e-6, 'the map opens at the zone centre setting (AC-02)');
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
    await page.waitForFunction(() => document.querySelector('#panel')?.innerText.includes('Click the plot edge that faces the road'), null, { timeout: 10_000 });
    check(true, 'closed plot without a road asks for the road edge (AC-08)');
    check(!(await panelText(page)).includes('Concept designs'), 'no designs are shown before a road is chosen (AC-08)');
    const tealBefore = await tealPixels(page, await plotScreenBox(page, P1));

    await page.evaluate(() => {
      const { dispatch } = window.__plotStudio;
      dispatch({ type: 'toggleRoadEdge', index: 0 });
      dispatch({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    });
    await page.waitForSelector('.design', { timeout: 10_000 });
    await settle(page);
    await page.waitForTimeout(1500);
    const text = await panelText(page);
    check(/2,00\d\s*m²|1,99\d\s*m²/.test(text), 'plot area reads about 2,000 m² (AC-03)');
    check(/16,000\s*m²/.test(text), 'panel shows the 16,000 m² floor-area limit (AC-13)');
    check(text.includes('Design A') && text.includes('Design B'), 'both designs are listed (AC-28)');
    check((await page.locator('.design').count()) === 2, 'two design cards with checklists');
    check((await page.locator('.design .check').count()) > 4, 'checklists have lines with pass or fail');
    check((await page.locator('.road-row input').count()) === 1, 'a road-width input is shown for the chosen edge (AC-09)');

    // Real buildings under the plot are hidden while it is drawn (AC-26) and that follows a vertex move (AC-37).
    const underP1 = await buildingsTouching(page, P1);
    check(underP1.layer !== null, 'the style has a 3D building layer to cut');
    check(underP1.source > 0, `P1 sits over real buildings in the map data (${underP1.source} touching)`);
    await page.waitForFunction(() => window.__plotStudio.map.loaded(), null, { timeout: 15_000 });
    check((await buildingsTouching(page, P1)).rendered === 0, 'no real building is drawn inside the closed plot (AC-26)');
    const tealAfter = await tealPixels(page, await plotScreenBox(page, P1));
    check(tealAfter - tealBefore > 300, `the passing design is drawn over the plot once a road is chosen (+${tealAfter - tealBefore} teal pixels) (AC-26)`);
    await page.screenshot({ path: SHOT });
    console.log(`screenshot: ${SHOT}`);

    // Switching the design keeps working and an invalid width keeps the previous results (AC-10).
    await page.click('[data-action="show-B"]');
    check((await page.locator('[data-action="show-B"]').getAttribute('aria-pressed')) === 'true', 'the design toggle switches to Design B');
    await page.fill('.road-row input', 'abc');
    // The panel redraws on the next animation frame, so wait for the message instead of reading it at once.
    await page.waitForSelector('.field-error', { timeout: 5_000 });
    check((await page.locator('.field-error').innerText()).length > 0, 'a bad road width shows a message (AC-10)');
    check((await page.locator('.design').count()) === 2, 'previous results stay while the width is invalid (AC-10)');
    await page.fill('.road-row input', '12');

    // Drag a vertex through the hook, as the editor would: results update without a reload (AC-37).
    const before = await panelText(page);
    await page.evaluate(
      ({ point }) => window.__plotStudio.dispatch({ type: 'moveVertex', index: 2, point }),
      { point: metresToLngLat([30, 25]) },
    );
    await page.waitForFunction((b) => document.querySelector('#panel').innerText !== b, before, { timeout: 10_000 });
    check(true, 'moving a vertex updates the panel (AC-37)');
    const P1_MOVED = [P1[0], P1[1], metresToLngLat([30, 25]), P1[3]];
    await page.waitForFunction(() => window.__plotStudio.map.loaded(), null, { timeout: 15_000 });
    await page.waitForTimeout(500);
    check((await buildingsTouching(page, P1_MOVED)).rendered === 0, 'buildings are cut again for the moved plot outline (AC-37)');

    // Real mouse clicks: clear, then draw four corners, close on the first, click an edge, type a width.
    await page.click('[data-action="clear"]');
    await page.waitForFunction(() => document.querySelector('#panel')?.innerText.includes('Draw your plot'), null, { timeout: 10_000 });
    await page.waitForFunction(() => window.__plotStudio.map.loaded(), null, { timeout: 15_000 });
    await page.waitForTimeout(500);
    const afterClear = await buildingsTouching(page, P1);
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
    await page.waitForFunction(() => document.querySelector('#panel')?.innerText.includes('Click the plot edge that faces the road'), null, { timeout: 10_000 });
    check(true, 'clicking the map draws a plot and clicking the first corner closes it');
    const mid = { x: (corners[0].x + corners[1].x) / 2, y: (corners[0].y + corners[1].y) / 2 };
    await page.mouse.move(...at(mid));
    await page.waitForTimeout(300);
    await page.mouse.click(...at(mid));
    await page.waitForSelector('.road-row input', { timeout: 10_000 });
    check(true, 'clicking a plot edge marks it as the road and shows the width input (AC-09)');
    await page.keyboard.type('12');
    await page.waitForSelector('.design', { timeout: 10_000 });
    check(true, 'typing a width shows the designs');

    await checkPanelStates(browser);

    // Layout at phone width: no horizontal scroll.
    const phone = await openApp(browser, { width: 390, height: 844 });
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 0, 'no horizontal scroll at 390 px wide');
    await phone.screenshot({ path: SHOT_MOBILE });
    console.log(`screenshot: ${SHOT_MOBILE}`);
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
console.log('\nbrowser check passed');
process.exit(0);
