// Live label probe: reproduce the v1.4 street-label failure against the
// LIVE Pages URL (not the local server) and dump the label subsystem state.
// Run: node tools/tests/live-label-probe.mjs [url]
// Defaults to https://bthompson91.github.io/djoogleearth/
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/whiteboard-audit/.browser-test/node_modules/playwright-core');
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const URL = process.argv[2] || 'https://bthompson91.github.io/djoogleearth/';
const OUT = process.argv[3] || '/tmp/dje-v14-live';

const browser = await chromium.launch({ executablePath: SHELL, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox', '--proxy-server=socks5://127.0.0.1:18080'] });
const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.split('\n')[0]));
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 200)); });
const labelReqs = [];
page.on('request', r => { if (r.url().includes('/data/labels/')) labelReqs.push(r.method() + ' ' + r.url()); });
page.on('response', r => { if (r.url().includes('/data/labels/')) labelReqs.push('  -> ' + r.status() + ' ' + r.url()); });
page.on('requestfailed', r => { if (r.url().includes('/data/')) labelReqs.push('  FAILED ' + r.url() + ' ' + (r.failure() || {}).errorText); });

console.log('loading', URL);
await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
await page.waitForSelector('#startCard .card', { timeout: 30000 });
console.log('version:', await page.evaluate(() => window.__dje.version));
await page.click('#btnStartFree');
await page.waitForTimeout(1000);
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); });

// direct in-page fetch test of the exact pack files the loader wants
const direct = await page.evaluate(async () => {
  const out = {};
  for (const f of ['1449_-379', '1449_-378']) {
    try {
      const r = await fetch(`data/labels/${f}.b64`);
      const t = await r.text();
      let n = null;
      try { const d = window.__dje.decodeLabels((() => { const bin = atob(t.replace(/\s/g, '')); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b.buffer; })()); n = d ? d.length : 'decode-null'; } catch (e) { n = 'decode-throw:' + e.message; }
      out[f] = { status: r.status, bytes: t.length, head: t.slice(0, 4), labels: n };
    } catch (e) { out[f] = { error: String(e) }; }
  }
  return out;
});
console.log('direct fetch:', JSON.stringify(direct, null, 2));

// poll the label subsystem for 30 s
for (let i = 0; i < 30; i++) {
  const s = await page.evaluate(() => ({
    cells: window.__dje.cells.size,
    packs: window.__dje.labelPacks.size,
    packKeys: [...window.__dje.labelPacks.keys()],
    meshes: window.__dje.labelGroup.children.length,
    keys: window.__dje.updateLabels._keys ? window.__dje.updateLabels._keys.slice(0, 80) : null,
    drone: { x: +window.__dje.drone.x.toFixed(1), z: +window.__dje.drone.z.toFixed(1) },
  }));
  console.log(`t=${i + 1}s`, JSON.stringify(s));
  if (s.meshes > 0 && s.packs > 0) break;
  await page.waitForTimeout(1000);
}

const detail = await page.evaluate(() => {
  const d = window.__dje;
  return {
    packs: [...d.labelPacks.entries()].map(([k, v]) => [k, v.length]),
    meshes: d.labelGroup.children.map(m => ({
      name: m.userData.label.name,
      pos: [+m.position.x.toFixed(1), +m.position.y.toFixed(2), +m.position.z.toFixed(1)],
      rotY: +m.rotation.y.toFixed(2),
      opacity: +m.material.opacity.toFixed(2),
      visible: m.visible, inScene: !!m.parent,
      map: m.material.map ? { w: m.material.map.image.width, h: m.material.map.image.height } : null,
      matType: m.material.type, transparent: m.material.transparent, depthWrite: m.material.depthWrite,
    })),
    labelGroupInScene: !!d.labelGroup.parent,
    labelGroupChildren: d.labelGroup.children.length,
  };
});
console.log('detail:', JSON.stringify(detail, null, 2));
console.log('label requests:', JSON.stringify(labelReqs, null, 2));
console.log('errors:', JSON.stringify(errors.slice(0, 5)));

// visual: gimbal straight down from 25 m, same framing as labels-over.png
await page.evaluate(() => { const d = window.__dje.drone; d.y = 25; d.heading = 0; d.gimbal = -90; });
await page.waitForTimeout(1500);
await page.screenshot({ path: OUT + '/labels-live-25m.png' });
console.log('saved', OUT + '/labels-live-25m.png');
await browser.close();
