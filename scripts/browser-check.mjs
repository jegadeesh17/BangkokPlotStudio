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
const SHOT_MOBILE = join(tmpdir(), 'plot-studio-mobile.png');
const CENTRE = [100.5635, 13.7295];
const LOAD_TIMEOUT_MS = 60_000;

const failures = [];
const consoleErrors = [];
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

const panelText = (page) => page.locator('#panel').innerText();

async function main() {
  const server = await startPreview();
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await openApp(browser, { width: 1440, height: 900 });
    check(true, 'map loaded');
    check((await panelText(page)).includes('Draw your plot'), 'panel prompts to draw a plot before anything is drawn');
    check((await page.locator('.legend').innerText()).includes('approximate'), 'legend labels the zone outline as approximate');
    check(/Condominium/.test(await panelText(page)), 'building type reads Condominium');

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
    await page.screenshot({ path: SHOT });
    console.log(`screenshot: ${SHOT}`);

    // Switching the design keeps working and an invalid width keeps the previous results (AC-10).
    await page.click('[data-action="show-B"]');
    check((await page.locator('[data-action="show-B"]').getAttribute('aria-pressed')) === 'true', 'the design toggle switches to Design B');
    await page.fill('.road-row input', 'abc');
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

    // Real mouse clicks: clear, then draw four corners, close on the first, click an edge, type a width.
    await page.click('[data-action="clear"]');
    await page.waitForFunction(() => document.querySelector('#panel')?.innerText.includes('Draw your plot'), null, { timeout: 10_000 });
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
    await page.mouse.click(...at(corners[0]));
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
