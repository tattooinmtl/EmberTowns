import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { startStaticServer } from './server.mjs';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('dist/index.html missing — run `npm run build` first.');
  process.exit(1);
}
const artifacts = path.join(root, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const srv = await startStaticServer(dist);
const browser = await chromium.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => logs.push('[pageerror] ' + (e.stack || e.message)));
const t0 = Date.now();
try {
  await page.goto(srv.url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ember && window.__ember.ready === true, null, { timeout: 120000 });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: path.join(artifacts, 'smoke-initial.png') });
  const info = await page.evaluate(() => {
    const e = window.__ember;
    const s = e.snapshot();
    const p = e.world.getProbes();
    return {
      coins: s.coins, pop: s.pop, jobs: s.jobs, water: s.water, day: s.day, clock: s.clock,
      buildings: s.buildings.length, views: p.viewCount, selected: p.selected,
      boot: !!document.getElementById('boot'),
      render: e.world.renderer.info.render,
      canvas: { w: document.getElementById('scene').clientWidth, h: document.getElementById('scene').clientHeight },
    };
  });
  console.log('elapsed ms', Date.now() - t0);
  console.log(JSON.stringify(info, null, 2));
} catch (err) {
  console.error('SMOKE FAILED', err.message);
  try { await page.screenshot({ path: path.join(artifacts, 'smoke-failed.png') }); } catch { /* ignore */ }
} finally {
  console.log('LOGS', logs.length);
  for (const l of logs.slice(0, 25)) console.log(l);
  await browser.close();
  await srv.close();
}
