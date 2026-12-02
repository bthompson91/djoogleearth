// djoogleearth v1.4.7 harness — preset spawns, spawn guard, street labels,
// delayed-pack takeoffs (v1.4 live defect), deliberate building crash
// (real crashes must still fire), stale autoLand takeoff, v1.4.3 ground
// no-fade (grass flicker fix), v1.4.4 satellite ground + fallback,
// v1.4.5 per-shape satellite hiding (no green/tan flip on a failing net),
// v1.4.6 batched satellite redraw (no rapid satellite/procedural alternation
// while tiles stream), v1.4.7 satellite plane above the grass, no shape
// hiding (no single-frame green flash at Crown).
// Run: node tools/tests/v14-harness.mjs
//   (static server on 8901 must be running for the default local URL)
// Live: DJE_URL=https://bthompson91.github.io/djoogleearth/ \
//        DJE_PROXY=socks5://127.0.0.1:18080 node tools/tests/v14-harness.mjs
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/whiteboard-audit/.browser-test/node_modules/playwright-core');
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const URL = process.env.DJE_URL || 'http://127.0.0.1:8901/index.html';
const PROXY = process.env.DJE_PROXY || '';

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('PASS', name, detail !== undefined ? JSON.stringify(detail) : ''); }
  else { fail++; console.log('FAIL', name, detail !== undefined ? JSON.stringify(detail) : ''); }
}

const PRESETS = {
  'Braybrook': [-37.784, 144.857], 'Maidstone': [-37.7831, 144.8696],
  'Crown Melbourne': [-37.825002, 144.95777], 'MCG': [-37.818499, 144.983043],
  'Melbourne CBD': [-37.813511, 144.96291], 'Box Hill North': [-37.755, 145.116],
};
// the OLD preset points — all three inside buildings, must be guarded now
const OLD_BAD = {
  'Crown (old)': [-37.8246, 144.9577], 'MCG (old)': [-37.8199, 144.9834],
  'CBD (old)': [-37.8136, 144.9631],
};

const launchArgs = ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'];
if (PROXY) launchArgs.push('--proxy-server=' + PROXY);
const browser = await chromium.launch({ executablePath: SHELL, args: launchArgs });
const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.split('\n')[0]));
page.on('console', m => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errors.push('CONSOLE: ' + m.text().slice(0, 200)); });
await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
await page.waitForSelector('#startCard .card', { timeout: 30000 });
check('version is 1.4.7', await page.evaluate(() => window.__dje.version) === '1.4.7');
await page.click('#btnStartFree');
await page.waitForTimeout(1000);

async function waitForCells(pg, n = 20, timeoutMs = 90000) {
  for (let t = 0; t < timeoutMs; t += 500) {
    const c = await pg.evaluate(() => window.__dje.cells.size);
    if (c >= n) return c;
    await pg.waitForTimeout(500);
  }
  return await pg.evaluate(() => window.__dje.cells.size);
}
async function landIfFlying(pg) {
  let d = await pg.evaluate(() => ({ state: window.__dje.drone.state }));
  if (d.state === 'flying') {
    await pg.keyboard.press('Space');
    for (let i = 0; i < 30 && d.state !== 'landed'; i++) {
      await pg.waitForTimeout(500);
      d = await pg.evaluate(() => ({ state: window.__dje.drone.state }));
    }
  }
  return d.state;
}

// ---------- 1. every preset spawns clear and takes off without a crash ----------
for (const [name, [lat, lon]] of Object.entries(PRESETS)) {
  await page.evaluate(([la, lo]) => { window.__dje.recenter(la, lo); }, [lat, lon]);
  const n = await waitForCells(page);
  const spawn = await page.evaluate(() => {
    const d = window.__dje.drone;
    return { x: d.x, z: d.z, blocked: window.__dje.pointBlockedByBuilding(d.x, d.z), cells: window.__dje.cells.size };
  });
  check(`preset ${name}: spawn clear of buildings`, spawn.blocked === false && Math.hypot(spawn.x, spawn.z) < 0.01, { ...spawn, cellsLoaded: n });
  const crashes0 = await page.evaluate(() => window.__dje.drone.crashes);
  await page.keyboard.press('Space');
  await page.waitForTimeout(2500);
  const d = await page.evaluate(() => ({ state: window.__dje.drone.state, y: window.__dje.drone.y, crashes: window.__dje.drone.crashes }));
  check(`preset ${name}: takeoff, no crash`, d.state === 'flying' && d.crashes === crashes0, d);
  await landIfFlying(page);
}

// ---------- 2. spawn guard: old (in-building) points get nudged, then fly ----------
for (const [name, [lat, lon]] of Object.entries(OLD_BAD)) {
  await page.evaluate(([la, lo]) => { window.__dje.recenter(la, lo); }, [lat, lon]);
  await waitForCells(page);
  const g = await page.evaluate(() => {
    const d = window.__dje.drone;
    return { x: d.x, z: d.z, moved: Math.hypot(d.x, d.z), blocked: window.__dje.pointBlockedByBuilding(d.x, d.z),
      homeMoved: Math.hypot(d.home.x, d.home.z), homeBlocked: window.__dje.pointBlockedByBuilding(d.home.x, d.home.z, 1.5) };
  });
  check(`guard ${name}: spawn nudged out of building`, g.moved > 2 && g.blocked === false && g.homeBlocked === false, g);
  const crashes0 = await page.evaluate(() => window.__dje.drone.crashes);
  await page.keyboard.press('Space');
  await page.waitForTimeout(2500);
  const d = await page.evaluate(() => ({ state: window.__dje.drone.state, crashes: window.__dje.drone.crashes }));
  check(`guard ${name}: takeoff after nudge, no crash`, d.state === 'flying' && d.crashes === crashes0, d);
  await landIfFlying(page);
}

// ---------- 3. street labels render near the drone (sprites, readable range) ----------
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); });
await waitForCells(page);
let labels = null;
for (let i = 0; i < 20; i++) {
  labels = await page.evaluate(() => ({
    packs: window.__dje.labelPacks.size,
    meshes: window.__dje.labelGroup.children.length,
    names: window.__dje.labelGroup.children.slice(0, 4).map(m => m.userData.label.name),
    sprites: window.__dje.labelGroup.children.filter(m => m.isSprite).length,
  }));
  if (labels.meshes > 0) break;
  await page.waitForTimeout(500);
}
check('labels: packs loaded and meshes rendered near drone', labels.packs > 0 && labels.meshes > 0, labels);
const labelDetail = await page.evaluate(() => {
  const d = window.__dje.drone;
  const ms = window.__dje.labelGroup.children;
  const dists = ms.map(m => Math.hypot(m.position.x - d.x, m.position.z - d.z)).sort((a, b) => a - b);
  return {
    nearest: dists.length ? +dists[0].toFixed(0) : null,
    within100: dists.filter(x => x < 100).length,
    allSprites: ms.length > 0 && ms.every(m => m.isSprite),
    detail: ms.slice(0, 6).map(m => ({ name: m.userData.label.name, opacity: +m.material.opacity.toFixed(2), hasTexture: !!m.material.map })),
  };
});
check('labels: billboard sprites, nearest label readable (<130 m)', labelDetail.allSprites && labelDetail.nearest !== null && labelDetail.nearest < 130, labelDetail);
check('labels: meshes have textures and are visible (opacity > 0)', labelDetail.detail.length > 0 && labelDetail.detail.every(l => l.hasTexture && l.opacity > 0), labelDetail.detail);
// eyeball shot: 25 m up, gimbal straight down over the CBD grid — a street
// name must be legible in the frame, not just present in the scene graph
await page.evaluate(() => { const d = window.__dje.drone; d.y = 25; d.heading = 0; d.gimbal = -90; });
await page.waitForTimeout(1500);
await page.screenshot({ path: '/tmp/dje-v13/labels-cbd-30m.png' });

// ---------- 4. stale autoLand: landing interrupted by a fly-to must not sink the next takeoff ----------
// (v1.4 bug, found by the crash probe: recenter() left autoLand set, so the
//  next takeoff descended under the autoLand override and sagged to ~1.9 m)
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); });
await waitForCells(page);
await page.keyboard.press('Space'); // take off
await page.waitForTimeout(1500);
await page.keyboard.press('Space'); // start landing (autoLand=true, descending)
await page.waitForTimeout(300); // still descending, not yet down
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); }); // fly-to mid-landing
await waitForCells(page);
await page.keyboard.press('Space'); // take off again
await page.keyboard.down('ArrowUp'); // climb
await page.waitForTimeout(4000);
await page.keyboard.up('ArrowUp');
const stale = await page.evaluate(() => ({ state: window.__dje.drone.state, y: +window.__dje.drone.y.toFixed(2), crashes: window.__dje.drone.crashes }));
check('stale autoLand: takeoff after interrupted landing climbs, no crash', stale.state === 'flying' && stale.y > 2.0, stale);
await landIfFlying(page);

// ---------- 5. deliberate flight into a building still crashes ----------
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); });
await waitForCells(page);
const approach = await page.evaluate(() => {
  const d = window.__dje.drone;
  const cands = [];
  for (const [, cell] of window.__dje.cells) {
    for (const b of cell.boxes) {
      if (b.h < 10) continue;
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      cands.push({ dist: Math.hypot(cx - d.x, cz - d.z), b, cx, cz });
    }
  }
  cands.sort((a, b) => a.dist - b.dist);
  for (const c of cands) {
    if (c.dist < 30 || c.dist > 150) continue;
    const dx = c.cx - d.x, dz = c.cz - d.z, L = Math.hypot(dx, dz);
    const ux = dx / L, uz = dz / L;
    const half = Math.max(c.b.maxX - c.b.minX, c.b.maxZ - c.b.minZ) / 2 + 20;
    const px = c.cx - ux * half, pz = c.cz - uz * half;
    if (window.__dje.pointBlockedByBuilding(px, pz, 2.0)) continue; // approach must be open ground
    d.x = px; d.z = pz; d.heading = Math.atan2(ux, -uz);
    d.vx = d.vz = d.vy = 0;
    return { targetH: c.b.h, dist: +c.dist.toFixed(0), approach: { x: +px.toFixed(1), z: +pz.toFixed(1) } };
  }
  return null;
});
check('deliberate crash: found a tall building with a clear approach', approach !== null, approach);
if (approach) {
  const crashes0 = await page.evaluate(() => window.__dje.drone.crashes);
  await page.keyboard.press('Space'); // take off at the approach point
  await page.waitForTimeout(800);
  // drive the flight model directly: headless swiftshader renders ~1 fps,
  // so wall-clock key-hold polling would need minutes for the drone to
  // cover 20 m (probe: 1.4 m in 15 s of wall time at 5 m/s sim speed).
  // stepFlight(1/60) is the same code path rAF calls — only the pacing
  // is bypassed — and it reaches the building in ~170 steps.
  const crashed = await page.evaluate(() => {
    const d = window.__dje.drone;
    window.__dje.stick.fwd = 1;
    let steps = 0;
    for (let i = 0; i < 1200; i++) { window.__dje.stepFlight(1 / 60); steps++; if (d.state === 'crashed') break; }
    window.__dje.stick.fwd = 0;
    return { steps, state: d.state, crashes: d.crashes, x: +d.x.toFixed(1), z: +d.z.toFixed(1) };
  });
  const what = await page.evaluate(() => document.querySelector('#crashWhat') ? document.querySelector('#crashWhat').textContent : '');
  check('deliberate crash: flying into a building at speed still crashes', crashed.state === 'crashed' && crashed.crashes === crashes0 + 1, { ...crashed, what });
  await page.click('#btnCrashRetry');
  await page.waitForTimeout(800);
  const after = await page.evaluate(() => ({ state: window.__dje.drone.state, blocked: window.__dje.pointBlockedByBuilding(window.__dje.drone.x, window.__dje.drone.z) }));
  check('deliberate crash: retry resets to open ground, landed', after.state === 'landed' && after.blocked === false, after);
}

// ---------- 6. delayed pack loading: takeoff while cells stream in, 0 crashes ----------
// (v1.4 live defect: cells arrive over the network after takeoff; a box
//  appearing around the climbing drone must nudge, never crash)
{
  const ctx2 = await browser.newContext({ viewport: { width: 800, height: 500 } });
  const pg = await ctx2.newPage();
  pg.on('pageerror', e => errors.push('DELAY PAGEERROR: ' + e.message.split('\n')[0]));
  await pg.route('**/data/packs/*.b64', route => setTimeout(() => route.continue(), 4000));
  await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await pg.waitForSelector('#startCard .card', { timeout: 30000 });
  await pg.click('#btnStartFree');
  await pg.waitForTimeout(500);
  for (const [name, [lat, lon]] of Object.entries({ 'CBD': PRESETS['Melbourne CBD'], 'Crown Melbourne': PRESETS['Crown Melbourne'], 'MCG': PRESETS['MCG'] })) {
    await pg.evaluate(([la, lo]) => { window.__dje.recenter(la, lo); }, [lat, lon]);
    await pg.waitForTimeout(200); // cells have NOT arrived yet
    const cellsAtTakeoff = await pg.evaluate(() => window.__dje.cells.size);
    const crashes0 = await pg.evaluate(() => window.__dje.drone.crashes);
    await pg.keyboard.press('Space');
    await pg.keyboard.down('ArrowUp'); // climb while the cells stream in
    let last = null;
    for (let i = 0; i < 60; i++) {
      await pg.waitForTimeout(200);
      last = await pg.evaluate(() => ({ state: window.__dje.drone.state, y: +window.__dje.drone.y.toFixed(1), crashes: window.__dje.drone.crashes, cells: window.__dje.cells.size }));
      if (last.state === 'crashed') break;
    }
    await pg.keyboard.up('ArrowUp');
    check(`delayed packs ${name}: takeoff while cells stream in, 0 crashes`, last.state === 'flying' && last.crashes === crashes0, { ...last, cellsAtTakeoff });
    await landIfFlying(pg);
  }
  await ctx2.close();
}

// ---------- 7. mode pill tap cycles modes; menu auto-hides on selection ----------
{
  // tap the pill and wait for the label to follow the mode (the pill now
  // updates synchronously in cycleMode, but poll anyway — headless frames
  // are ~1 s apart and updateHUD is throttled)
  async function tapModePill(expectMode, expectPill) {
    await page.click('#modePill');
    for (let i = 0; i < 20; i++) {
      const s = await page.evaluate(() => ({ mode: window.__dje.drone.mode, pill: document.querySelector('#modePill').textContent }));
      if (s.mode === expectMode && new RegExp(expectPill).test(s.pill)) return s;
      await page.waitForTimeout(250);
    }
    return await page.evaluate(() => ({ mode: window.__dje.drone.mode, pill: document.querySelector('#modePill').textContent }));
  }
  const mode0 = await page.evaluate(() => window.__dje.drone.mode);
  const mode1 = await tapModePill('sport', 'SPORT');
  const mode2 = await tapModePill('cine', 'CINE');
  const mode3 = await tapModePill('normal', 'NORMAL');
  check('mode pill: tap cycles Normal -> Sport -> Cine -> Normal', mode0 === 'normal' && mode1.mode === 'sport' && mode2.mode === 'cine' && mode3.mode === 'normal', { mode0, mode1, mode2, mode3 });

  await page.click('#btnMenu');
  await page.waitForTimeout(300);
  const menuOpen = await page.evaluate(() => !document.querySelector('#menuPanel').classList.contains('hidden'));
  await page.click('#btnMap');
  await page.waitForTimeout(300);
  const menuClosed = await page.evaluate(() => document.querySelector('#menuPanel').classList.contains('hidden'));
  check('menu auto-hide: picking a menu item closes the menu', menuOpen && menuClosed, { menuOpen, menuClosed });

  await page.click('#btnMenu');
  await page.waitForTimeout(300);
  await page.click('#btnFlyPanel');
  await page.waitForTimeout(300);
  const flyOpen = await page.evaluate(() => !document.querySelector('#flyPanel').classList.contains('hidden'));
  await page.click('#flyPanel [data-fly="-37.784,144.857"]'); // Braybrook
  await page.waitForTimeout(300);
  const flyClosed = await page.evaluate(() => document.querySelector('#flyPanel').classList.contains('hidden'));
  check('fly panel auto-hide: picking a preset closes the fly panel', flyOpen && flyClosed, { flyOpen, flyClosed });
}

// ---------- 8. My location: GPS granted recentres, denied warns and stays ----------
// granted: fresh context with a stubbed position (CBD road, known open ground)
{
  const ctxG = await browser.newContext({
    viewport: { width: 800, height: 500 },
    geolocation: { latitude: -37.813511, longitude: 144.96291 },
    permissions: ['geolocation'],
  });
  const pg = await ctxG.newPage();
  pg.on('pageerror', e => errors.push('GPS PAGEERROR: ' + e.message.split('\n')[0]));
  await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await pg.waitForSelector('#startCard .card', { timeout: 30000 });
  await pg.click('#btnStartFree');
  await pg.waitForTimeout(1000);
  await pg.click('#btnMenu');
  await pg.waitForTimeout(300);
  await pg.click('#btnFlyPanel');
  await pg.waitForTimeout(300);
  await pg.click('#btnGPS');
  let warn = '';
  // read warnMsg, not #warn: the on-screen text only lives 5 s, and a
  // headless evaluate can take 19 s while two swiftshader renderers
  // compete, so polling the DOM text misses the window — warnMsg persists
  for (let i = 0; i < 40; i++) {
    await pg.waitForTimeout(250);
    warn = await pg.evaluate(() => window.__dje.warnMsg);
    if (/GPS ±/.test(warn)) break;
  }
  const after = await pg.evaluate(() => ({ lat: window.__dje.origin.lat, lon: window.__dje.origin.lon }));
  check('GPS granted: moves to the GPS fix and shows accuracy', /GPS ±\d+ m/.test(warn) && Math.abs(after.lat - (-37.813511)) < 0.001 && Math.abs(after.lon - 144.96291) < 0.001, { after, warn });
  await ctxG.close();
}
// denied: default context (no geolocation permission) — must warn and stay put
{
  const ctxD = await browser.newContext({ viewport: { width: 800, height: 500 } });
  const pg = await ctxD.newPage();
  await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await pg.waitForSelector('#startCard .card', { timeout: 30000 });
  await pg.click('#btnStartFree');
  await pg.waitForTimeout(1000);
  const before = await pg.evaluate(() => ({ lat: window.__dje.origin.lat, lon: window.__dje.origin.lon }));
  await pg.click('#btnMenu');
  await pg.waitForTimeout(300);
  await pg.click('#btnFlyPanel');
  await pg.waitForTimeout(300);
  await pg.click('#btnGPS');
  let warn = '';
  for (let i = 0; i < 20; i++) {
    await pg.waitForTimeout(500);
    warn = await pg.evaluate(() => document.querySelector('#warn').textContent);
    if (/denied|unavailable|timed out/i.test(warn)) break;
  }
  const after = await pg.evaluate(() => ({ lat: window.__dje.origin.lat, lon: window.__dje.origin.lon }));
  check('GPS denied: warns and stays where it was', /denied|unavailable|timed out/i.test(warn) && after.lat === before.lat && after.lon === before.lon, { before, after, warn });
  await ctxD.close();
}

// ---------- 8. v1.4.3: ground shapes do not fade (grass flicker fix) ----------
// Video 2 proved the flicker: episodic green/tan bursts while hovering as
// late cells fade in over 0.7 s; settled hover is pixel-frozen. Ground
// shapes (park/urban/road/lines) now render at full opacity from birth;
// only buildings (+ water) still fade.
{
  async function grabBack(pg) {
    const b64 = await pg.evaluate(() => new Promise(res => {
      requestAnimationFrame(() => {
        const cv = document.querySelector('#scene canvas');
        const gl = cv.getContext('webgl2') || cv.getContext('webgl');
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
        const px = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const out = new Uint8Array(w * h * 4);
        for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
        let s = '';
        for (let i = 0; i < out.length; i += 8192) s += String.fromCharCode.apply(null, out.subarray(i, i + 8192));
        res({ w, h, b64: btoa(s) });
      });
    }));
    return { w: b64.w, h: b64.h, px: Buffer.from(b64.b64, 'base64') };
  }
  function nearGroundChanged(a, b) {
    const { w, h } = a;
    const y0 = Math.floor(h * 0.60), y1 = Math.floor(h * 0.90);
    const x0 = Math.floor(w * 0.20), x1 = Math.floor(w * 0.80);
    let tot = 0, ch = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4;
      const d = Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) + Math.abs(a.px[i + 2] - b.px[i + 2]);
      tot++;
      if (d > 25) ch++;
    }
    return +(100 * ch / tot).toFixed(2);
  }
  // 8a. hover settled at Emu Road: near ground frozen between grabs 2 s apart
  await page.evaluate(() => { window.__dje.recenter(-37.5527, 144.729, 'Emu Road'); });
  await waitForCells(page, 20);
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const d = window.__dje.drone;
    d.state = 'landed'; d.y = 28; d.heading = 85 * Math.PI / 180; d.gimbal = 0; d.vx = 0; d.vz = 0; d.vy = 0;
  });
  await page.waitForTimeout(1500);
  const g1 = await grabBack(page);
  await page.waitForTimeout(2000);
  const g2 = await grabBack(page);
  const hoverCh = nearGroundChanged(g1, g2);
  check('v1.4.3 hover settled: near ground frozen (changed < 0.5%)', hoverCh < 0.5, { changedPct: hoverCh });

  // 8b+8c. delayed packs: ground opaque from birth, buildings still fade —
  // first on arrival, then again after teleporting +900 m east twice
  // (streaming under motion, the phone's case). The check is per NEW cell
  // (keys not present before the move): a whole-scene check would pass
  // vacuously on old cells after a teleport. The building ramp itself was
  // observed directly in probe /tmp/dje-grass9.mjs (opacity 0 -> 0.71 -> 1);
  // swiftshader frames are ~1 s apart during the build burst, so a mid-ramp
  // sample is timing luck — the harness asserts the fade mechanism instead
  // (building material is a transparent fade material, ending at opacity 1).
  async function pollArrival(pg, label, beforeKeys) {
    let groundOpaque = false, bldgFadeMat = false, bldgFinal = null;
    for (let i = 0; i < 200; i++) {
      const s = await pg.evaluate((bk) => {
        const beforeSet = new Set(bk);
        const out = { cells: window.__dje.cells.size, fading: 0, newSeen: 0, parkOk: false, bldgFade: false, bldgOp: null };
        for (const [k, c] of window.__dje.cells) {
          if (c.fade < 1) out.fading++;
          if (beforeSet.has(k)) continue;
          out.newSeen++;
          c.group.traverse(o => {
            const m = o.material;
            if (!m || !m.userData || !m.userData.isCellClone) return;
            const hex = m.color ? m.color.getHex() : 0;
            if (hex === 0x4d7a35 && m.opacity === 1 && !m.transparent) out.parkOk = true;
            if (hex === 0xb8a88e) { if (m.transparent) out.bldgFade = true; out.bldgOp = +m.opacity.toFixed(2); }
          });
        }
        return out;
      }, beforeKeys);
      if (s.parkOk) groundOpaque = true;
      if (s.bldgFade) bldgFadeMat = true;
      if (s.bldgOp !== null) bldgFinal = s.bldgOp;
      if (s.newSeen > 0 && s.fading === 0 && s.cells >= 25) break;
      await pg.waitForTimeout(100);
    }
    check(`v1.4.3 ${label}: ground opaque from birth while cells fade in`, groundOpaque, { groundOpaque });
    check(`v1.4.3 ${label}: buildings still fade (transparent fade material, end opacity 1)`, bldgFadeMat && bldgFinal === 1, { bldgFadeMat, bldgFinal });
  }
  async function cellKeys(pg) {
    return pg.evaluate(() => [...window.__dje.cells.keys()]);
  }
  const ctx3 = await browser.newContext({ viewport: { width: 800, height: 500 } });
  const pg = await ctx3.newPage();
  pg.on('pageerror', e => errors.push('FADE PAGEERROR: ' + e.message.split('\n')[0]));
  await pg.route('**/data/packs/*.b64', route => setTimeout(() => route.continue(), 3000));
  await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await pg.waitForSelector('#startCard .card', { timeout: 30000 });
  await pg.click('#btnStartFree');
  await pg.waitForTimeout(500);
  await pg.evaluate(() => { window.__dje.recenter(-37.5527, 144.729, 'Emu Road'); });
  await pollArrival(pg, 'delayed arrival', []);
  for (const hop of [1, 2]) {
    const before = await cellKeys(pg);
    await pg.evaluate(() => { window.__dje.drone.x += 900; });
    await pollArrival(pg, `teleport +900 m east x${hop}`, before);
  }
  await ctx3.close();
}

async function satState(pg) {
  return pg.evaluate(() => {
    let park = 0, parkHidden = 0, urban = 0, urbanHidden = 0, road = 0, roadHidden = 0;
    window.__dje.scene.traverse(o => {
      const m = o.material;
      if (!m || !m.color) return;
      const hex = m.color.getHex();
      if (hex === 0x4d7a35) { park++; if (!o.visible) parkHidden++; }
      else if (hex === 0x8a8578) { urban++; if (!o.visible) urbanHidden++; }
      else if (hex === 0x3c3f44) { road++; if (!o.visible) roadHidden++; }
    });
    // v1.4.7 invariant: no park/urban shape is EVER hidden — the satellite
    // plane sits above the grass (y=0.13 vs 0.12) so its imagery covers the
    // shapes by depth where a tile is loaded, and the shapes show through
    // the transparent plane where no tile is loaded. Any hidden shape is
    // the old per-shape hiding leaking back in.
    return { active: window.__dje.satActive, loaded: window.__dje.satLoaded, planeVisible: window.__dje.satMesh.visible, planeY: window.__dje.satPlaneY, park, parkHidden, urban, urbanHidden, road, roadHidden };
  });
}

// ---------- 9. v1.4.4: satellite ground loads; blocked fetch falls back ----------
const SAT_DIR = '/tmp/dje-sat-tiles'; // shared by sections 9 and 10
// The sandbox headless browser cannot CONNECT to Esri (the egress proxy
// blocks its tunnel — curl/node fetch work, the browser's does not), so the
// load check serves REAL Esri tile bytes (downloaded with node fetch, cached
// in /tmp/dje-sat-tiles/) via route interception. That exercises the app's
// whole fetch -> Blob -> ImageBitmap -> canvas -> texture -> plane path
// with genuine imagery; the raw TLS connection to Esri is verified by curl
// (200, real 256x256 JPEG). On the user's phone the fetch goes direct.
// 9a. tiles load: satellite active, plane visible, NO park/urban shape
//   hidden (v1.4.7: the plane sits above the grass and covers the shapes
//   by depth where a tile is loaded — nothing is hidden, ever), roads stay.
// 9b. tiles blocked: satellite inactive, plane hidden, park/urban visible, no errors.
{
  async function ensureSatTiles() {
    fs.mkdirSync(SAT_DIR, { recursive: true });
    const missing = [];
    for (let y = 80411; y <= 80418; y++) for (let x = 118273; x <= 118280; x++) {
      if (!fs.existsSync(`${SAT_DIR}/${y}_${x}.jpg`)) missing.push([y, x]);
    }
    for (let i = 0; i < missing.length; i += 8) {
      await Promise.all(missing.slice(i, i + 8).map(async ([y, x]) => {
        const resp = await fetch(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/17/${y}/${x}`);
        if (!resp.ok) throw new Error(`sat tile ${y}/${x}: HTTP ${resp.status}`);
        fs.writeFileSync(`${SAT_DIR}/${y}_${x}.jpg`, Buffer.from(await resp.arrayBuffer()));
      }));
    }
    return 64 - missing.length;
  }
  const cached = await ensureSatTiles();
  check('v1.4.4 satellite fixtures: 64 real Esri tiles available', cached >= 0 && fs.readdirSync(SAT_DIR).filter(f => f.endsWith('.jpg')).length === 64, { cached });
  // 9a. tiles served -> satellite on
  {
    const ctx4 = await browser.newContext({ viewport: { width: 800, height: 500 } });
    const pg = await ctx4.newPage();
    pg.on('pageerror', e => errors.push('SAT PAGEERROR: ' + e.message.split('\n')[0]));
    await pg.route('**/server.arcgisonline.com/**', route => {
      const m = route.request().url().match(/\/tile\/(\d+)\/(\d+)\/(\d+)/);
      if (!m) return route.abort();
      const [, z, y, x] = m;
      const p = `${SAT_DIR}/${y}_${x}.jpg`;
      return fs.existsSync(p) ? route.fulfill({ path: p, contentType: 'image/jpeg' }) : route.abort();
    });
    await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
    await pg.waitForSelector('#startCard .card', { timeout: 30000 });
    await pg.click('#btnStartFree');
    await pg.waitForTimeout(500);
    await pg.evaluate(() => {
      const d = window.__dje.drone;
      d.state = 'landed'; d.y = 28; d.heading = 0; d.gimbal = 0;
    });
    let s = null;
    for (let i = 0; i < 40; i++) {
      s = await satState(pg);
      if (s.active && s.loaded >= 40) break;
      await pg.waitForTimeout(2000);
    }
    check('v1.4.4 satellite loads: active, plane visible, >=10 tiles', s.active && s.planeVisible && s.loaded >= 10, s);
    check('v1.4.7 satellite on: NO shape hidden (plane covers by depth), roads visible', s.park > 0 && s.parkHidden === 0 && s.urban > 0 && s.urbanHidden === 0 && s.road > 0 && s.roadHidden === 0, s);
    check('v1.4.7 satellite plane above the grass (0.12 < y < 0.15)', s.planeY > 0.12 && s.planeY < 0.15, s);
    await pg.screenshot({ path: '/tmp/dje-v14/sat-28m.png', timeout: 120000 });
    await ctx4.close();
  }
  // 9b. tiles blocked -> fallback to procedural, no errors
  {
    const ctx5 = await browser.newContext({ viewport: { width: 800, height: 500 } });
    const pg = await ctx5.newPage();
    pg.on('pageerror', e => errors.push('SATFALLBACK PAGEERROR: ' + e.message.split('\n')[0]));
    await pg.route('**/server.arcgisonline.com/**', route => route.abort());
    await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
    await pg.waitForSelector('#startCard .card', { timeout: 30000 });
    await pg.click('#btnStartFree');
    await pg.waitForTimeout(500);
    await pg.evaluate(() => {
      const d = window.__dje.drone;
      d.state = 'landed'; d.y = 28; d.heading = 0; d.gimbal = 0;
    });
    await pg.waitForTimeout(12000);
    const s = await satState(pg);
    check('v1.4.4 satellite blocked: inactive, plane hidden (procedural fallback)', !s.active && !s.planeVisible, s);
    check('v1.4.4 satellite blocked: park/urban visible again', s.park > 0 && s.parkHidden === 0 && s.urban > 0 && s.urbanHidden === 0, s);
    await pg.screenshot({ path: '/tmp/dje-v14/sat-fallback.png', timeout: 120000 });
    await ctx5.close();
  }
}

// ---------- 10. v1.4.7: no shape hidden on an intermittent network ----------
// v1.4.4 hid ALL park/urban shapes whenever any fetch was in flight (once
// any tile had ever loaded), so on a network that only intermittently
// reaches Esri the whole ground flipped green (shapes) <-> tan (hidden,
// no imagery) every few seconds — the user's video 3 (53 s, two flips
// while hovering). v1.4.5 hid a shape only where imagery was actually
// rendered under it; v1.4.7 removes the hiding entirely (the plane sits
// above the grass and covers the shapes by depth). The invariant now is
// simpler and stronger: NO park/urban shape is EVER hidden, whatever the
// network does.
// 10a. one tile served, the rest slow-failing: no shape hidden in any
//   sample, state stable, plane above grass.
// 10b. zero tiles served: shapes stay visible and the state is stable.
{
  // 10a. intermittent: the first tile loads, every other fetch hangs ~1.2 s
  // then fails — a slow-failing network, like the phone's VPN-blocked Esri.
  {
    const ctx6 = await browser.newContext({ viewport: { width: 800, height: 500 } });
    const pg = await ctx6.newPage();
    pg.on('pageerror', e => errors.push('SATFLAP PAGEERROR: ' + e.message.split('\n')[0]));
    let served = 0;
    await pg.route('**/server.arcgisonline.com/**', async route => {
      const m = route.request().url().match(/\/tile\/(\d+)\/(\d+)\/(\d+)/);
      if (served === 0 && m) {
        const [, z, y, x] = m;
        const p = `${SAT_DIR}/${y}_${x}.jpg`;
        if (fs.existsSync(p)) { served++; return route.fulfill({ path: p, contentType: 'image/jpeg' }); }
      }
      await new Promise(r => setTimeout(r, 1200));
      return route.abort();
    });
    await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
    await pg.waitForSelector('#startCard .card', { timeout: 30000 });
    await pg.click('#btnStartFree');
    await pg.waitForTimeout(500);
    await pg.evaluate(() => {
      const d = window.__dje.drone;
      d.state = 'landed'; d.y = 28; d.heading = 0; d.gimbal = 0;
    });
    let first = null;
    for (let i = 0; i < 10; i++) {
      first = await satState(pg);
      if (first.loaded >= 1) break;
      await pg.waitForTimeout(2000);
    }
    const samples = [first];
    for (let i = 0; i < 3; i++) { await pg.waitForTimeout(2000); samples.push(await satState(pg)); }
    const stable = samples.every(s => s.parkHidden === samples[0].parkHidden && s.urbanHidden === samples[0].urbanHidden && s.active === samples[0].active && s.loaded === samples[0].loaded);
    check('v1.4.7 intermittent fetch: no shape ever hidden, state stable', samples[0].loaded >= 1 && stable && samples.every(s => s.parkHidden === 0 && s.urbanHidden === 0), samples.map(s => [s.loaded, s.parkHidden, s.urbanHidden, s.active]));
    check('v1.4.7 intermittent fetch: plane above grass in every sample', samples.every(s => s.planeY > 0.12 && s.planeY < 0.15), samples.map(s => s.planeY));
    await ctx6.close();
  }
  // 10b. zero tiles: shapes stay visible, state stable over 6 s.
  {
    const ctx7 = await browser.newContext({ viewport: { width: 800, height: 500 } });
    const pg = await ctx7.newPage();
    pg.on('pageerror', e => errors.push('SATFLAP0 PAGEERROR: ' + e.message.split('\n')[0]));
    await pg.route('**/server.arcgisonline.com/**', route => route.abort());
    await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
    await pg.waitForSelector('#startCard .card', { timeout: 30000 });
    await pg.click('#btnStartFree');
    await pg.waitForTimeout(500);
    await pg.evaluate(() => {
      const d = window.__dje.drone;
      d.state = 'landed'; d.y = 28; d.heading = 0; d.gimbal = 0;
    });
    const s0 = await satState(pg);
    await pg.waitForTimeout(6000);
    const s1 = await satState(pg);
    check('v1.4.5 zero tiles: shapes stay visible, state stable', !s0.active && !s0.planeVisible && s0.parkHidden === 0 && s0.urbanHidden === 0 && s0.park > 0 && s0.urban > 0 && s1.parkHidden === s0.parkHidden && s1.urbanHidden === s0.urbanHidden && s1.active === s0.active, { s0, s1 });
    await ctx7.close();
  }
}

// ---------- 11. v1.4.6: no rapid satellite/procedural alternation while tiles stream ----------
// Video 4 (user's phone, v1.4.5): while hovering at 21.1 m with tiles
// streaming in, the whole ground alternated between satellite imagery and
// flat procedural green in 1-5 frame bursts, several times a second —
// faster than the 700 ms tick, so not the region flip and not the in-flight
// clause. The JS state is monotonic (proven by instrumented headless repros:
// visibility, region and loaded never toggle; no drawImage throws), so the
// flip was the texture re-upload churn: v1.4.5 redrew the whole 2048x2048
// canvas and re-uploaded the 16 MB texture on EVERY tile completion, so on
// the phone the texture was rebuilt on nearly every rendered frame. v1.4.6
// batches the redraw onto the 700 ms tick (satCanvasDirty): tile arrivals
// only mark it dirty. This check hovers with IDB-cached tiles streaming
// rapidly and asserts (a) the rendered ground changes state at most once
// (the single legitimate procedural -> satellite transition, never an
// alternation) and (b) canvas redraws are batched, far fewer than tiles.
{
  const ctx8 = await browser.newContext({ viewport: { width: 400, height: 250 } });
  const pg = await ctx8.newPage();
  pg.on('pageerror', e => errors.push('SATFLIP6 PAGEERROR: ' + e.message.split('\n')[0]));
  // count canvas redraws (clearRect on the 2048 satCanvas) before the app loads
  await pg.addInitScript(() => {
    window.__redrawCount = 0;
    const origClear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...a) {
      if (this.canvas && this.canvas.width === 2048) window.__redrawCount++;
      return origClear.apply(this, a);
    };
  });
  await pg.route('**/server.arcgisonline.com/**', async route => {
    const m = route.request().url().match(/\/tile\/(\d+)\/(\d+)\/(\d+)/);
    if (!m) return route.abort();
    const [, z, y, x] = m;
    const p = `${SAT_DIR}/${y}_${x}.jpg`;
    if (!fs.existsSync(p)) return route.abort();
    return route.fulfill({ path: p, contentType: 'image/jpeg' });
  });
  await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await pg.waitForSelector('#startCard .card', { timeout: 30000 });
  // pre-populate IDB so tiles stream rapidly (IDB hits, like the phone)
  const tiles = {};
  for (let y = 80411; y <= 80418; y++) for (let x = 118273; x <= 118280; x++) {
    tiles[`17/${x}/${y}`] = fs.readFileSync(`${SAT_DIR}/${y}_${x}.jpg`).toString('base64');
  }
  await pg.evaluate(async (tiles) => {
    const db = await new Promise((res, rej) => {
      const rq = indexedDB.open('dje-sat', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('tiles');
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
    const tx = db.transaction('tiles', 'readwrite');
    for (const [k, b64] of Object.entries(tiles)) {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      tx.objectStore('tiles').put(new Blob([bytes], { type: 'image/jpeg' }), k);
    }
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  }, tiles);
  await pg.click('#btnStartFree');
  await pg.waitForTimeout(500);
  await pg.evaluate(() => {
    const d = window.__dje.drone;
    d.state = 'flying'; d.y = 21.1; d.heading = 16 * Math.PI / 180; d.gimbal = 0;
    d.vx = 0; d.vy = 0; d.vz = 0;
  });
  // minimal per-frame sampler: 1 ground patch (mean/std) + state + redraws
  await pg.evaluate(() => {
    window.__flipLog = [];
    const cv = document.querySelector('#scene canvas');
    const gl = cv.getContext('webgl2') || cv.getContext('webgl');
    function sample() {
      requestAnimationFrame(sample);
      const dje = window.__dje;
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
      const w = Math.max(4, Math.round(W * 0.05)), h = Math.max(4, Math.round(H * 0.08));
      const x = Math.round(W * 0.38), y = Math.round(H * (1 - 0.72 - 0.08));
      const buf = new Uint8Array(w * h * 4);
      gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      let sum = 0, sum2 = 0; const n = w * h;
      for (let i = 0; i < n; i++) { const g = (buf[i * 4] + buf[i * 4 + 1] + buf[i * 4 + 2]) / 3; sum += g; sum2 += g * g; }
      const mean = sum / n;
      window.__flipLog.push({
        loaded: dje.satLoaded, planeVis: dje.satMesh.visible,
        texVer: dje.satMesh.material.map.version, redraws: window.__redrawCount,
        sd: +Math.sqrt(Math.max(0, sum2 / n - mean * mean)).toFixed(1),
      });
    }
    requestAnimationFrame(sample);
  });
  await pg.waitForTimeout(45000);
  const flip = await pg.evaluate(() => window.__flipLog);
  await ctx8.close();
  // classify each sample: flat procedural (low std) vs satellite (high std)
  const cls = flip.map(e => (e.sd < 20 ? 'P' : e.sd > 30 ? 'S' : '?'));
  let transitions = 0;
  for (let i = 1; i < cls.length; i++) if (cls[i] !== '?' && cls[i - 1] !== '?' && cls[i] !== cls[i - 1]) transitions++;
  const last = flip[flip.length - 1];
  // headless renders ~0.5-2 fps, so the sample count is low; the point is
  // that the ground never alternates between the two states.
  check('v1.4.6 streaming hover: ground changes state at most once (no rapid alternation)', flip.length >= 10 && transitions <= 1, { samples: flip.length, transitions, first: cls[0], last: cls[cls.length - 1] });
  check('v1.4.6 streaming hover: tiles streamed in', last.loaded >= 20, { loaded: last.loaded });
  check('v1.4.6 streaming hover: canvas redraws batched, far fewer than tiles', last.loaded >= 20 && last.redraws < last.loaded * 0.6, { loaded: last.loaded, redraws: last.redraws, texVer: last.texVer });
}

// ---------- 12. v1.4.7: no single-frame green flash at Crown ----------
// Video 5 (user's phone, v1.4.6): hovering at Crown, ALT ~18 m, HDG ~270°,
// the centre promenade was rock steady but a strip of the nearest ground
// at the bottom-left flashed BRIGHT GREEN for single frames (0.83 s,
// 5.10 s, 5.47 s, 5.70 s, 5.87 s, 6.30 s, 6.57 s, each 1-3 frames,
// 0.17-0.43 s apart), tan in between. Root cause: the z-order was
// inverted — the satellite plane (y=0.05) sat BELOW the grass (y=0.12),
// so the grass covered the imagery wherever a park shape existed and the
// per-shape hiding was the only thing letting it show. v1.4.7 puts the
// plane above the grass (y=0.13) and removes the hiding entirely, so the
// imagery wins by depth and there is no visibility toggle left to flip.
// This check hovers at the Crown preset with tiles streaming and samples
// the bottom nearest-ground patches at full frame rate (rAF, once per
// rendered frame — headless renders ~0.5-2 fps, so a 1-frame phone flash
// could fall between sampled frames; the structural checks — plane above
// grass, no shape ever hidden — are what make the mechanism impossible,
// and the pixel check guards the behaviour). It asserts that once
// satellite imagery has shown in a patch, that patch never goes back to
// flat green.
{
  const SAT_CROWN_DIR = '/tmp/dje-sat-tiles-crown';
  async function ensureSatTilesCrown() {
    fs.mkdirSync(SAT_CROWN_DIR, { recursive: true });
    const missing = [];
    for (let y = 80430; y <= 80437; y++) for (let x = 118310; x <= 118317; x++) {
      if (!fs.existsSync(`${SAT_CROWN_DIR}/${y}_${x}.jpg`)) missing.push([y, x]);
    }
    for (let i = 0; i < missing.length; i += 8) {
      await Promise.all(missing.slice(i, i + 8).map(async ([y, x]) => {
        const resp = await fetch(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/17/${y}/${x}`);
        if (!resp.ok) throw new Error(`sat crown tile ${y}/${x}: HTTP ${resp.status}`);
        fs.writeFileSync(`${SAT_CROWN_DIR}/${y}_${x}.jpg`, Buffer.from(await resp.arrayBuffer()));
      }));
    }
    return fs.readdirSync(SAT_CROWN_DIR).filter(f => f.endsWith('.jpg')).length;
  }
  const crownCached = await ensureSatTilesCrown();
  check('v1.4.7 crown fixtures: 64 real Esri tiles available', crownCached === 64, { crownCached });
  const ctx9 = await browser.newContext({ viewport: { width: 400, height: 250 } });
  const pg = await ctx9.newPage();
  pg.on('pageerror', e => errors.push('SATFLASH7 PAGEERROR: ' + e.message.split('\n')[0]));
  await pg.route('**/server.arcgisonline.com/**', route => {
    const m = route.request().url().match(/\/tile\/(\d+)\/(\d+)\/(\d+)/);
    if (!m) return route.abort();
    const [, z, y, x] = m;
    const p = `${SAT_CROWN_DIR}/${y}_${x}.jpg`;
    return fs.existsSync(p) ? route.fulfill({ path: p, contentType: 'image/jpeg' }) : route.abort();
  });
  await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await pg.waitForSelector('#startCard .card', { timeout: 30000 });
  // pre-populate IDB so Crown tiles stream rapidly (IDB hits, like the phone)
  const crownTiles = {};
  for (let y = 80430; y <= 80437; y++) for (let x = 118310; x <= 118317; x++) {
    crownTiles[`17/${x}/${y}`] = fs.readFileSync(`${SAT_CROWN_DIR}/${y}_${x}.jpg`).toString('base64');
  }
  await pg.evaluate(async (tiles) => {
    const db = await new Promise((res, rej) => {
      const rq = indexedDB.open('dje-sat', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('tiles');
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
    const tx = db.transaction('tiles', 'readwrite');
    for (const [k, b64] of Object.entries(tiles)) {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      tx.objectStore('tiles').put(new Blob([bytes], { type: 'image/jpeg' }), k);
    }
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  }, crownTiles);
  await pg.click('#btnStartFree');
  await pg.waitForTimeout(500);
  // hover at the Crown preset, like video 5: ALT ~18 m, heading west
  await pg.evaluate(() => { window.__dje.recenter(-37.825002, 144.95777, 'Crown Melbourne'); });
  await pg.waitForTimeout(1500);
  await pg.evaluate(() => {
    const d = window.__dje.drone;
    d.state = 'flying'; d.y = 18; d.heading = 270 * Math.PI / 180; d.gimbal = 0;
    d.vx = 0; d.vy = 0; d.vz = 0;
  });
  // full-rate sampler: bottom nearest-ground patches (the video 5 flash
  // location) + a centre control patch, every rendered frame.
  await pg.evaluate(() => {
    window.__flashLog = [];
    const cv = document.querySelector('#scene canvas');
    const gl = cv.getContext('webgl2') || cv.getContext('webgl');
    function patch(xf, yfTop, wf, hf) {
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
      const w = Math.max(4, Math.round(W * wf)), h = Math.max(4, Math.round(H * hf));
      const x = Math.round(W * xf), y = Math.round(H * (1 - yfTop - hf));
      const buf = new Uint8Array(w * h * 4);
      gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      let sr = 0, sg = 0, sb = 0, sum = 0, sum2 = 0; const n = w * h;
      for (let i = 0; i < n; i++) {
        sr += buf[i * 4]; sg += buf[i * 4 + 1]; sb += buf[i * 4 + 2];
        const g = (buf[i * 4] + buf[i * 4 + 1] + buf[i * 4 + 2]) / 3; sum += g; sum2 += g * g;
      }
      const mean = sum / n;
      return { r: +(sr / n).toFixed(1), g: +(sg / n).toFixed(1), b: +(sb / n).toFixed(1), sd: +Math.sqrt(Math.max(0, sum2 / n - mean * mean)).toFixed(1) };
    }
    function sample() {
      requestAnimationFrame(sample);
      const dje = window.__dje;
      window.__flashLog.push({
        loaded: dje.satLoaded, planeVis: dje.satMesh.visible, planeY: dje.satPlaneY,
        bl: patch(0.06, 0.88, 0.10, 0.08),
        bm: patch(0.25, 0.88, 0.10, 0.08),
        bc: patch(0.45, 0.88, 0.10, 0.08),
        ctr: patch(0.38, 0.64, 0.05, 0.08),
      });
    }
    requestAnimationFrame(sample);
  });
  // Adaptive wait: the full harness renders slowly (~0.3 fps) and the
  // 700 ms satellite tick is starved, so in a fixed 45 s window only ~20
  // of 64 tiles load and the tiles under the bottom patches may not have
  // arrived yet (the last full run stalled at loaded=20 with the patches
  // still flat). Poll until the imagery is actually rendering in the
  // sampled patches (any patch sd > 8 while loaded >= 20), up to 180 s,
  // then sample the streaming/settled state for a further 30 s. If the
  // precondition never becomes true the check below fails on satShown.
  let preconditionMet = false;
  for (let waited = 0; waited < 180000 && !preconditionMet; waited += 5000) {
    await pg.waitForTimeout(5000);
    preconditionMet = await pg.evaluate(() => {
      const log = window.__flashLog || [];
      return log.some(e => e.loaded >= 20 && (e.bl.sd > 8 || e.bm.sd > 8 || e.bc.sd > 8 || e.ctr.sd > 8));
    });
  }
  await pg.waitForTimeout(30000);
  const flash = await pg.evaluate(() => window.__flashLog);
  const st = await satState(pg);
  await ctx9.close();
  // A flash is a TRANSIENT colour change: the video 5 flash was tan
  // [~105,~108,~115] -> dark green [54,72,49] -> tan, i.e. a change that
  // reverts within 1-2 frames. The procedural->satellite appearance is a
  // single change that persists. So per patch, count mean-colour changes
  // > 20 (any channel) between consecutive sampled frames and allow at
  // most one (the appearance); a flash needs >= 2. A colour classifier
  // does NOT work here: the satellite imagery under the bottom patches at
  // Crown is lawn, green like the procedural grass (G-R ~32), differing
  // only in texture (sd 3.3 flat -> 9-18 textured once tiles arrive). So
  // satellite-showing is proven by texture instead: any sampled patch
  // reaching sd > 8 while tiles are loaded (flat procedural grass is
  // sd 3.3-4.4). (Section 11's sd > 30 control does not transfer: it
  // hovers at the Braybrook default spawn, not Crown.)
  const changeOf = (a, b) => Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
  const keys = ['bl', 'bm', 'bc', 'ctr'];
  const changes = { bl: 0, bm: 0, bc: 0, ctr: 0 };
  let satShown = false;
  for (let i = 0; i < flash.length; i++) {
    if (flash[i].loaded >= 20 && keys.some(k => flash[i][k].sd > 8)) satShown = true;
    if (i === 0) continue;
    for (const k of keys) if (changeOf(flash[i - 1][k], flash[i][k]) > 20) changes[k]++;
  }
  const maxChanges = Math.max(...Object.values(changes));
  check('v1.4.7 crown hover: no single-frame green flash once satellite shows', flash.length >= 10 && satShown && maxChanges <= 1, { samples: flash.length, preconditionMet, satShown, maxChanges, changes });
  check('v1.4.7 crown hover: tiles streamed in, plane visible', st.loaded >= 20 && st.planeVisible, { loaded: st.loaded, planeVisible: st.planeVisible });
  check('v1.4.7 crown hover: no shape hidden, plane above grass', (st.park > 0 || st.urban > 0) && st.parkHidden === 0 && st.urbanHidden === 0 && st.roadHidden === 0 && st.planeY > 0.12 && st.planeY < 0.15, st);
}

check('no page errors', errors.length === 0, errors.slice(0, 3));
await browser.close();
console.log(`\nv1.4.7 harness: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
