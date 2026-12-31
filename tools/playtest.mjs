import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { startStaticServer } from './server.mjs';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const artifacts = path.join(root, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('dist/index.html missing - run npm run build first.');
  process.exit(1);
}

const LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const FOOT = {
  road: [1, 1], wall: [1, 1], gatehouse: [2, 1], house: [2, 2], town_hall: [4, 3], school: [2, 2], park: [3, 3],
  wheat_field: [3, 2], barley_field: [3, 2], well: [1, 1], mill: [2, 2], bakery: [2, 2], storage: [2, 2],
  sheep_farm: [3, 3], cattle_farm: [3, 3], pig_farm: [3, 3], slaughterhouse: [2, 2],
  general_store: [2, 2], meat_market: [2, 2], street_vendor: [1, 1], community_market: [3, 2],
  // Phase 1: paved roads, extraction camps and the Manor House monument
  paved_road: [1, 1], lumber_camp: [2, 2], stonecutter_camp: [2, 2], forester_camp: [2, 2], gathering_hut: [2, 2], fishing_hut: [2, 2], hunting_camp: [2, 2], manor: [3, 3],
};
const CAT_OF = {
  wheat_field: 'farming', barley_field: 'farming', well: 'farming',
  mill: 'production', bakery: 'production', storage: 'production',
  sheep_farm: 'livestock', cattle_farm: 'livestock', pig_farm: 'livestock', slaughterhouse: 'livestock',
  general_store: 'markets', meat_market: 'markets', street_vendor: 'markets', community_market: 'markets',
  house: 'town', town_hall: 'town', school: 'town', park: 'town', road: 'roads', wall: 'roads', gatehouse: 'roads',
  paved_road: 'roads', manor: 'town',
  lumber_camp: 'extraction', stonecutter_camp: 'extraction', forester_camp: 'extraction', gathering_hut: 'extraction', fishing_hut: 'extraction', hunting_camp: 'extraction',
};
const ALL_TYPES = Object.keys(FOOT);
// the original 21 types built by the showcase town (Phase 1 types are built and checked in section 13)
const SHOWCASE_TYPES = ALL_TYPES.filter((t) => !['paved_road', 'lumber_camp', 'stonecutter_camp', 'forester_camp', 'gathering_hut', 'fishing_hut', 'hunting_camp', 'manor'].includes(t));

const report = {
  startedAt: new Date().toISOString(), checks: [], screenshots: [], animation: {}, resourcesAfterChain: null,
  consoleErrors: [], pageErrors: [], consoleWarnings: [], mobile: {},
};
let passCount = 0;
let failCount = 0;
function check(name, ok, detail = '') {
  report.checks.push({ name, ok: !!ok, detail: String(detail) });
  if (ok) passCount += 1; else failCount += 1;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  - ' + detail : ''));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const varies = (vals, eps = 1e-4) => {
  const nums = vals.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (nums.length < 2) return false;
  return Math.max(...nums) - Math.min(...nums) > eps;
};
const round = (v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
const roadProbeOf = (pr, s, gx, gz) => {
  const b = s.buildings.find((x) => x.type === 'road' && x.gx === gx && x.gz === gz);
  const v = b ? pr.views[b.id] : undefined;
  return v ? { kind: v.roadKind, mask: v.roadMask } : null;
};
// independent neighbour-mask calculation used to verify the ghost preview against the snapshot
const roadMaskFromSnap = (s, gx, gz) => {
  const has = (x, z) => s.buildings.some((b) => b.type === 'road' && b.gx === x && b.gz === z);
  return (has(gx, gz - 1) ? 1 : 0) | (has(gx + 1, gz) ? 2 : 0) | (has(gx, gz + 1) ? 4 : 0) | (has(gx - 1, gz) ? 8 : 0);
};
// paved-road aware variants (dirt and paved roads share one junction network)
const roadProbeAnyOf = (pr, s, gx, gz) => {
  const b = s.buildings.find((x) => (x.type === 'road' || x.type === 'paved_road') && x.gx === gx && x.gz === gz);
  const v = b ? pr.views[b.id] : undefined;
  return v ? { type: b.type, kind: v.roadKind, mask: v.roadMask } : null;
};
const roadMaskAnyFromSnap = (s, gx, gz) => {
  const has = (x, z) => s.buildings.some((b) => (b.type === 'road' || b.type === 'paved_road') && b.gx === x && b.gz === z);
  return (has(gx, gz - 1) ? 1 : 0) | (has(gx + 1, gz) ? 2 : 0) | (has(gx, gz + 1) ? 4 : 0) | (has(gx - 1, gz) ? 8 : 0);
};
const roadKindOfMask = (m) => {
  const n = (m & 1 ? 1 : 0) + (m & 2 ? 1 : 0) + (m & 4 ? 1 : 0) + (m & 8 ? 1 : 0);
  if (n === 0) return 'isolated';
  if (n === 1) return 'end';
  if (n === 2) return (m & 5) === 5 || (m & 10) === 10 ? 'straight' : 'corner';
  if (n === 3) return 't';
  return 'cross';
};

const srv = await startStaticServer(dist);
const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: LAUNCH_ARGS });

async function runDesktop() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') report.consoleErrors.push(m.text());
    else if (m.type() === 'warning') report.consoleWarnings.push(m.text());
  });
  page.on('pageerror', (e) => report.pageErrors.push(e.stack || e.message));

  const ev = (fn, arg) => page.evaluate(fn, arg);
  const snap = () => ev(() => JSON.parse(JSON.stringify(window.__ember.snapshot())));
  const probes = () => ev(() => window.__ember.probes());
  const adv = (sec) => ev((s) => { window.__ember.advance(s); return null; }, sec);
  const shot = async (name, wait = 280) => {
    await sleep(wait);
    await page.screenshot({ path: path.join(artifacts, name) });
    report.screenshots.push(name);
    console.log('SHOT  ' + name);
  };
  const activeTool = () => ev(() => window.__ember.tool());
  const ghost = () => ev(() => window.__ember.ghost());
  const toasts = () => ev(() => Array.from(document.querySelectorAll('#toasts .toast')).map((t) => ({ text: t.textContent || '', cls: t.className })));
  const readInspector = () => ev(() => {
    const el = document.getElementById('inspector');
    if (!el || el.hidden) return { hidden: true, title: '', status: '', text: '', actions: [], addonCards: [], segButtons: [], demolishDisabled: false, demolishText: '' };
    return {
      hidden: false,
      title: el.querySelector('.insp-title h2')?.textContent ?? '',
      status: el.querySelector('[data-live=status]')?.textContent ?? '',
      text: (el.textContent || '').replace(/\s+/g, ' '),
      actions: Array.from(el.querySelectorAll('[data-action]')).map((x) => (x.dataset.action || '') + ':' + (x.dataset.addon || x.dataset.mode || '')),
      addonCards: Array.from(el.querySelectorAll('.addon-card')).map((x) => x.dataset.addon + (x.classList.contains('is-active') ? '*' : '') + (x.classList.contains('cant-afford') ? '!' : '')),
      segButtons: Array.from(el.querySelectorAll('.seg-btn')).map((x) => x.dataset.mode + (x.classList.contains('is-active') ? '*' : '')),
      demolishDisabled: !!el.querySelector('.btn-danger')?.disabled,
      demolishText: el.querySelector('.btn-danger')?.textContent ?? '',
    };
  });

  const panCamera = async (tx, tz) => {
    await ev(([x, z]) => { window.__ember.cam.tx = x; window.__ember.cam.tz = z; }, [tx, tz]);
    await sleep(1300);
  };

  // Hover the Road tool over a cell and read both the ghost and the shape of the ghost model on screen.
  const hoverRoadGhost = async (gx, gz) => {
    const sNow = await snap();
    const wantMask = roadMaskFromSnap(sNow, gx, gz);
    const wantKind = roadKindOfMask(wantMask);
    await moveToFootprint(gx, gz, 1, 1);
    await sleep(240);
    const g = await ghost();
    const pr = await probes();
    return { gx, gz, wantKind, wantMask, ghost: g, shape: pr.ghost };
  };
  const ghostOk = (r) => !!r.ghost && r.ghost.tool === 'road' && r.ghost.gx === r.gx && r.ghost.gz === r.gz && r.ghost.valid === true && !!r.shape && r.shape.visible === true && r.shape.roadMask === r.wantMask && r.shape.roadKind === r.wantKind;

  let lastCardCost = 0;
  async function pickTool(type, rot = 0) {
    const cur = await activeTool();
    const cat = CAT_OF[type];
    const card = page.locator(`#dock-cards [data-type='${type}']`);
    if (cur !== type) {
      await page.locator(`#dock-tabs [data-cat='${cat}']`).click();
      await sleep(140);
      const costTxt = await card.locator('.card-cost').innerText();
      lastCardCost = parseInt(costTxt.replace(/[^0-9]/g, ''), 10) || 0;
      await card.click();
      await sleep(170);
    } else {
      const costTxt = await card.locator('.card-cost').innerText();
      lastCardCost = parseInt(costTxt.replace(/[^0-9]/g, ''), 10) || 0;
    }
    for (let i = 0; i < rot; i++) {
      await page.keyboard.press('r');
      await sleep(90);
    }
    return activeTool();
  }

  async function moveToFootprint(gx, gz, w, d) {
    const pt = await ev(([x, z]) => window.__ember.screenOfWorld(x, z, 0.08), [gx + w / 2 - 14, gz + d / 2 - 14]);
    await page.mouse.move(pt.x, pt.y);
    await sleep(360);
    return pt;
  }

  async function place(type, gx, gz, rot = 0, opts = {}) {
    const t = await pickTool(type, rot);
    const [bw, bd] = FOOT[type];
    const w = rot % 2 === 0 ? bw : bd;
    const d = rot % 2 === 0 ? bd : bw;
    const pt = await moveToFootprint(gx, gz, w, d);
    const g = await ghost();
    if (opts.screenshotGhost) await shot(opts.screenshotGhost, 150);
    const before = await snap();
    await page.mouse.click(pt.x, pt.y, { button: 'left' });
    await sleep(320);
    const s = await snap();
    const built = s.buildings.find((b) => b.type === type && b.gx === gx && b.gz === gz);
    check(
      `place ${type} at (${gx},${gz}) rot ${rot}`,
      t === type && !!g && g.gx === gx && g.gz === gz && g.w === w && g.d === d && g.valid === true && !!built && s.coins === before.coins - lastCardCost,
      `tool=${t} ghost=${JSON.stringify(g)} coins ${before.coins}->${s.coins} (cost ${lastCardCost})` + (built ? ` id=${built.id}` : ' NOT BUILT'),
    );
    return built || { id: `missing-${type}-${gx}-${gz}`, type, gx, gz, missing: true };
  }

  async function selectByClick(id, ys = [1.0, 1.5, 0.6, 2.0, 0.3]) {
    for (const y of ys) {
      const pt = await ev(([bid, yy]) => window.__ember.screenOfBuilding(bid, yy), [id, y]);
      if (!pt) return null;
      await page.mouse.move(pt.x, pt.y);
      await sleep(90);
      await page.mouse.click(pt.x, pt.y, { button: 'left' });
      await sleep(240);
      const sel = await ev(() => window.__ember.probes().selected);
      if (sel === id) return { y, pt };
    }
    return null;
  }

  const earned = async (need, label) => {
    let s = await snap();
    let rounds = 0;
    while (s.coins < need && rounds < 12) {
      await adv(75);
      s = await snap();
      rounds += 1;
    }
    if (rounds > 0) console.log(`INFO  advanced ${rounds * 75}s to afford ${label} (coins now ${s.coins})`);
    return s;
  };

  async function addYard(houseId, addon, ys) {
    const sel = await selectByClick(houseId, ys);
    if (!sel) { check(`select house ${houseId} for yard ${addon}`, false, 'click did not select house'); return false; }
    await page.locator(`#inspector [data-action='addon'][data-addon='${addon}']`).click();
    await sleep(200);
    await adv(0.15);
    return true;
  }

  // ============================================================ 1. boot + initial state
  const t0 = Date.now();
  await page.goto(srv.url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ember && window.__ember.ready === true, null, { timeout: 120000 });
  await page.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 30000 });
  console.log('INFO  booted in ' + (Date.now() - t0) + 'ms');
  await sleep(700);

  // ============================================================ 1a. start menu + options & graphics
  const menu0 = await ev(() => {
    const el = document.getElementById('start-menu');
    const card = el.querySelector('.start-card').getBoundingClientRect();
    const btn = (id) => (document.getElementById(id)?.textContent || '').replace(/\s+/g, ' ').trim();
    const top = document.getElementById('topbar');
    return {
      hidden: el.hidden,
      card: { x: Math.round(card.x), y: Math.round(card.y), w: Math.round(card.width), h: Math.round(card.height) },
      vw: innerWidth, vh: innerHeight,
      bodyClass: document.body.className,
      hudHidden: getComputedStyle(top).display === 'none' && getComputedStyle(document.getElementById('dock')).display === 'none' && getComputedStyle(document.getElementById('ledger')).display === 'none',
      buttons: [btn('btn-play'), btn('btn-options'), btn('btn-handbook')],
      presetChip: btn('start-preset'),
      overflowX: document.documentElement.scrollWidth - innerWidth,
    };
  });
  check('start menu opens on boot with Start Building, Options & Graphics and Handbook, HUD hidden', !menu0.hidden && menu0.card.w > 0 && menu0.card.x >= 0 && menu0.card.x + menu0.card.w <= menu0.vw && menu0.card.y >= 0 && menu0.card.y + menu0.card.h <= menu0.vh && menu0.bodyClass.includes('in-menu') && menu0.hudHidden && menu0.buttons[0].includes('Start Building') && menu0.buttons[1].includes('Options') && menu0.buttons[2].includes('Handbook') && menu0.presetChip.includes('RTX 3060') && menu0.overflowX <= 0, JSON.stringify(menu0));
  const st0 = await ev(() => window.__ember.settings());
  check('default graphics preset is Desktop · RTX 3060: 100% res, 2048px soft shadows, 60 FPS cap, Frame Gen off', st0.preset === 'rtx3060' && st0.resolutionScale === 1 && st0.maxPixelRatio === 2 && st0.shadows === 'high' && st0.ambientDetail === 'high' && st0.frameRateCap === 60 && st0.frameGen === 'off' && st0.showFps === false && st0.runtime.shadowsEnabled === true && st0.runtime.shadowSize === 2048 && st0.runtime.pixelRatio === 1 && st0.runtime.toneMapping === 'aces' && st0.runtime.preserveDrawingBuffer === true && st0.menuOpen === true && st0.settingsOpen === false, JSON.stringify(st0));
  const sFrozenMenu = await snap();
  await sleep(450);
  const sFrozenMenu2 = await snap();
  check('simulation stays frozen while the start menu is open', sFrozenMenu.time === sFrozenMenu2.time && sFrozenMenu2.time === 0 && sFrozenMenu2.coins === 600, `time ${sFrozenMenu.time} -> ${sFrozenMenu2.time}`);
  await shot('desktop-00-start-menu.png', 300);

  const mapUi0 = await ev(() => {
    const btns = Array.from(document.querySelectorAll('#map-size-list .map-size-btn')).map((b) => ({ size: b.dataset.size, active: b.classList.contains('is-active'), text: (b.textContent || '').replace(/\s+/g, ' ').trim() }));
    return {
      btns,
      continueHidden: document.getElementById('btn-continue').hidden,
      playLabel: (document.getElementById('btn-play').textContent || '').replace(/\s+/g, ' ').trim(),
      saveNote: (document.getElementById('start-save')?.textContent || '').trim(),
      storedSave: localStorage.getItem('embertowns.save.v1'),
      grid: window.__ember.snapshot().grid,
    };
  });
  check('start menu offers 3 map sizes, defaults to Small 28×28, hides Continue and notes autosave', mapUi0.btns.map((b) => b.size).join(',') === 'small,medium,large' && mapUi0.btns[0].active && mapUi0.btns[0].text.includes('Small') && mapUi0.btns[0].text.includes('28×28') && mapUi0.btns[1].text.includes('Medium') && mapUi0.btns[1].text.includes('44×44') && mapUi0.btns[2].text.includes('Large') && mapUi0.btns[2].text.includes('64×64') && mapUi0.continueHidden === true && mapUi0.playLabel.includes('Small 28×28') && /autosave/i.test(mapUi0.saveNote) && !mapUi0.storedSave && mapUi0.grid === 28, JSON.stringify(mapUi0));
  await page.locator("#map-size-list [data-size='large']").click();
  await sleep(520);
  const mapUiL = await ev(() => ({ grid: window.__ember.snapshot().grid, nodes: window.__ember.snapshot().nodes.length, mapSize: window.__ember.mapSize(), active: document.querySelector('#map-size-list .map-size-btn.is-active')?.dataset.size, play: document.getElementById('btn-play').textContent }));
  check('choosing Large on the start menu rebuilds the previewed island at 64×64', mapUiL.grid === 64 && mapUiL.mapSize === 'large' && mapUiL.active === 'large' && /Large 64×64/.test(mapUiL.play) && mapUiL.nodes === 178, JSON.stringify(mapUiL));
  await page.locator("#map-size-list [data-size='medium']").click();
  await sleep(520);
  const mapUiM = await ev(() => ({ grid: window.__ember.snapshot().grid, nodes: window.__ember.snapshot().nodes.length, mapSize: window.__ember.mapSize(), active: document.querySelector('#map-size-list .map-size-btn.is-active')?.dataset.size }));
  check('choosing Medium previews a 44×44 island with the area-scaled node scatter (84 nodes)', mapUiM.grid === 44 && mapUiM.nodes === 84 && mapUiM.mapSize === 'medium' && mapUiM.active === 'medium', JSON.stringify(mapUiM));
  await page.locator("#map-size-list [data-size='small']").click();
  await sleep(520);
  const mapUiS = await ev(() => ({ grid: window.__ember.snapshot().grid, nodes: window.__ember.snapshot().nodes.length, time: window.__ember.snapshot().time, active: document.querySelector('#map-size-list .map-size-btn.is-active')?.dataset.size, play: document.getElementById('btn-play').textContent }));
  check('switching back to Small restores the 28×28 island (34 nodes) and stays frozen at time 0', mapUiS.grid === 28 && mapUiS.nodes === 34 && mapUiS.time === 0 && mapUiS.active === 'small' && /Small 28×28/.test(mapUiS.play), JSON.stringify(mapUiS));

  await page.locator('#btn-options').click();
  await sleep(320);
  const opt0 = await ev(() => {
    const el = document.getElementById('settings-modal');
    const card = el.querySelector('.settings-card').getBoundingClientRect();
    const body = el.querySelector('.settings-body');
    const cards = Array.from(el.querySelectorAll('#preset-list .preset-card')).map((c) => ({ id: c.dataset.preset, active: c.classList.contains('is-active'), text: (c.textContent || '').replace(/\s+/g, ' ').trim() }));
    const ids = ['set-resolution', 'set-shadows', 'set-ambient', 'set-tonemap', 'set-exposure', 'set-fpscap', 'set-framegen', 'set-showfps', 'btn-detect-gpu', 'btn-fullscreen', 'btn-settings-reset'];
    return {
      hidden: el.hidden,
      cards,
      controls: ids.every((id) => !!document.getElementById(id)),
      fgOptions: Array.from(document.querySelectorAll('#set-framegen option')).map((o) => o.value),
      card: { x: Math.round(card.x), y: Math.round(card.y), w: Math.round(card.width), h: Math.round(card.height) },
      vw: innerWidth, vh: innerHeight,
      bodyFits: body.scrollHeight <= body.clientHeight + 1,
      settingsOpen: window.__ember.settings().settingsOpen,
    };
  });
  check('options dialog lists four graphics presets from AMD Radeon 680M (3 GB VRAM) to RTX (8 GB VRAM)', !opt0.hidden && opt0.settingsOpen === true && opt0.cards.length === 4 && opt0.cards[0].id === '680m' && opt0.cards[0].text.includes('AMD Radeon 680M') && opt0.cards[0].text.includes('3 GB VRAM') && opt0.cards[1].text.includes('GTX 1650') && opt0.cards[1].text.includes('4 GB VRAM') && opt0.cards[2].text.includes('RTX 3060') && opt0.cards[2].active === true && opt0.cards[3].id === 'rtx8g' && opt0.cards[3].text.includes('RTX') && opt0.cards[3].text.includes('8 GB VRAM'), JSON.stringify(opt0.cards.map((c) => ({ id: c.id, active: c.active }))));
  check('options dialog offers frame generation, FPS cap, resolution, shadows, ambient, tone mapping, exposure, FPS badge, GPU detect, fullscreen and reset', opt0.controls && opt0.fgOptions.join(',') === 'off,2x', JSON.stringify({ controls: opt0.controls, fgOptions: opt0.fgOptions }));
  check('options dialog fits within the 1440x900 viewport without scrolling and no page overflow', opt0.card.x >= 0 && opt0.card.y >= 0 && opt0.card.x + opt0.card.w <= opt0.vw && opt0.card.y + opt0.card.h <= opt0.vh && opt0.bodyFits, JSON.stringify({ card: opt0.card, bodyFits: opt0.bodyFits }));
  await shot('desktop-00-options.png', 250);

  await page.locator("#preset-list [data-preset='680m']").click();
  await sleep(420);
  const st680 = await ev(() => window.__ember.settings());
  check('Mobile · AMD Radeon 680M preset applies 70% resolution, 1024px low shadows, low ambient, 30 FPS cap and Frame Gen off', st680.preset === '680m' && st680.resolutionScale === 0.7 && st680.maxPixelRatio === 1 && st680.shadows === 'low' && st680.ambientDetail === 'low' && st680.frameRateCap === 30 && st680.frameGen === 'off' && st680.showFps === false && st680.runtime.pixelRatio === 0.7 && st680.runtime.shadowSize === 1024 && st680.runtime.shadowsEnabled === true && st680.runtime.ambientDetail === 'low' && Math.abs(st680.runtime.exposure - 1.04) < 1e-6 && st680.frameGenActive === false, JSON.stringify({ preset: st680.preset, runtime: st680.runtime }));
  await shot('desktop-00-options-680m.png', 350);

  await page.locator("#preset-list [data-preset='rtx8g']").click();
  await page.waitForFunction(() => window.__ember.settings().generatedFrames >= 2, null, { timeout: 30000 }).catch(() => {});
  const st8g = await ev(() => window.__ember.settings());
  check('RTX 8 GB preset applies 4096px ultra shadows, 120 FPS cap, Frame Gen 2×, FPS badge and 100% resolution', st8g.preset === 'rtx8g' && st8g.resolutionScale === 1 && st8g.maxPixelRatio === 2 && st8g.shadows === 'ultra' && st8g.ambientDetail === 'high' && st8g.frameRateCap === 120 && st8g.frameGen === '2x' && st8g.showFps === true && st8g.runtime.shadowSize === 4096 && st8g.runtime.shadowsEnabled === true && st8g.runtime.ambientDetail === 'high' && Math.abs(st8g.runtime.exposure - 1.07) < 1e-6 && st8g.frameGenActive === true, JSON.stringify({ preset: st8g.preset, fg: st8g.frameGen, runtime: st8g.runtime, active: st8g.frameGenActive }));
  const fgProbe = await ev(() => {
    const o = document.getElementById('fg-overlay');
    const s = window.__ember.settings();
    let px = null;
    try {
      const c = o.getContext('2d');
      const d = c.getImageData(Math.floor(o.width / 2), Math.floor(o.height / 2), 1, 1).data;
      px = [d[0], d[1], d[2], d[3]];
    } catch (e) {
      px = String(e);
    }
    return { generated: s.generatedFrames, renderFps: s.renderFps, fps: s.fps, overlayW: o.width, overlayH: o.height, overlayPointerEvents: getComputedStyle(o).pointerEvents, px, fpsHiddenAttr: document.getElementById('fps-counter').hidden };
  });
  check('Frame Generation 2× renders 3D at half rate and composites blended frames into a click-through 2D overlay', fgProbe.generated >= 2 && Array.isArray(fgProbe.px) && fgProbe.px[3] === 255 && fgProbe.px[0] + fgProbe.px[1] + fgProbe.px[2] > 45 && fgProbe.overlayW > 0 && fgProbe.overlayH > 0 && fgProbe.overlayPointerEvents === 'none' && fgProbe.renderFps <= fgProbe.fps && fgProbe.fpsHiddenAttr === false, JSON.stringify(fgProbe));
  await shot('desktop-00-framegen.png', 150);

  await page.locator('#set-framegen').selectOption('off');
  await sleep(350);
  const stCustom = await ev(() => ({
    s: window.__ember.settings(),
    chip: document.getElementById('preset-current').textContent,
    startChip: document.getElementById('start-preset').textContent,
    hint: document.getElementById('framegen-hint').textContent,
    activeCards: document.querySelectorAll('#preset-list .preset-card.is-active').length,
  }));
  check('changing a graphics control marks the preset as Custom, stops frame generation and leaves other values untouched', stCustom.s.preset === 'custom' && stCustom.s.frameGen === 'off' && stCustom.s.frameGenActive === false && Math.abs(stCustom.s.exposure - 1.07) < 1e-6 && stCustom.chip.includes('Custom') && stCustom.startChip.includes('Custom') && stCustom.hint.includes('full 3D render') && stCustom.activeCards === 0, JSON.stringify({ preset: stCustom.s.preset, exposure: stCustom.s.exposure, chip: stCustom.chip, activeCards: stCustom.activeCards }));

  await page.locator("#preset-list [data-preset='680m']").click();
  await sleep(260);
  await page.locator('#set-resolution').evaluate((el) => { el.value = '80'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(320);
  const stRes = await ev(() => ({ s: window.__ember.settings(), val: document.getElementById('val-res').textContent, chip: document.getElementById('preset-current').textContent }));
  check('resolution slider scales the renderer and switches the preset to Custom', stRes.s.resolutionScale === 0.8 && stRes.s.preset === 'custom' && Math.abs(stRes.s.runtime.pixelRatio - 0.8) < 1e-6 && stRes.val === '80%' && stRes.chip.includes('Custom'), JSON.stringify({ preset: stRes.s.preset, scale: stRes.s.resolutionScale, pixelRatio: stRes.s.runtime.pixelRatio, val: stRes.val }));

  await page.locator('#btn-detect-gpu').click();
  await sleep(420);
  const detected = await ev(() => ({ s: window.__ember.settings(), txt: document.getElementById('detect-result').textContent, active: document.querySelector('#preset-list .preset-card.is-active')?.dataset.preset || '' }));
  check('Detect my GPU applies the closest hardware preset and reports the renderer (SwiftShader falls back to RTX 3060)', detected.s.preset === 'rtx3060' && detected.active === 'rtx3060' && detected.txt.includes('Detected') && detected.txt.includes('RTX 3060') && detected.s.runtime.shadowSize === 2048, JSON.stringify({ preset: detected.s.preset, txt: detected.txt }));

  await page.locator("#preset-list [data-preset='rtx3060']").click();
  await sleep(300);
  await page.locator('#set-fpscap').selectOption('0');
  await sleep(280);
  const stCap = await ev(() => ({ s: window.__ember.settings(), summary: document.getElementById('settings-summary').textContent, chip: document.getElementById('preset-current').textContent }));
  check('frame-rate cap can be set to Uncapped and marks the preset as Custom', stCap.s.frameRateCap === 0 && stCap.s.preset === 'custom' && stCap.summary.includes('Uncapped FPS') && stCap.chip.includes('Custom'), JSON.stringify({ cap: stCap.s.frameRateCap, preset: stCap.s.preset }));
  await page.locator("#preset-list [data-preset='rtx3060']").click();
  await sleep(300);
  await page.locator('#settings-modal .modal-head .insp-close').click();
  await sleep(280);
  const optClosed = await ev(() => {
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem('embertowns.settings.v1') || 'null'); } catch { stored = null; }
    return { hidden: document.getElementById('settings-modal').hidden, open: window.__ember.settings().settingsOpen, preset: window.__ember.settings().preset, stored };
  });
  check('closing options returns to the start menu and settings persist in localStorage', optClosed.hidden && optClosed.open === false && optClosed.preset === 'rtx3060' && !!optClosed.stored && optClosed.stored.preset === 'rtx3060' && optClosed.stored.resolutionScale === 1 && optClosed.stored.frameGen === 'off' && optClosed.stored.shadows === 'high', JSON.stringify({ hidden: optClosed.hidden, preset: optClosed.preset, stored: optClosed.stored && { preset: optClosed.stored.preset, res: optClosed.stored.resolutionScale, fg: optClosed.stored.frameGen, shadows: optClosed.stored.shadows } }));

  await page.locator('#btn-handbook').click();
  await sleep(300);
  const helpOverMenu = await ev(() => {
    const h = document.getElementById('help-modal');
    const sm = document.getElementById('start-menu');
    const b = h.querySelector('.modal-card').getBoundingClientRect();
    const el = document.elementFromPoint(Math.round(b.x + b.width / 2), Math.round(b.y + 30));
    return { helpHidden: h.hidden, startHidden: sm.hidden, zHelp: Number(getComputedStyle(h).zIndex), zStart: Number(getComputedStyle(sm).zIndex), zSettings: Number(getComputedStyle(document.getElementById('settings-modal')).zIndex), onTop: !!el && !!el.closest('#help-modal'), helpOpen: window.__ember.settings().helpOpen, bodyClass: document.body.className };
  });
  check('Handbook opens above the start menu and keeps the town paused behind it', !helpOverMenu.helpHidden && !helpOverMenu.startHidden && helpOverMenu.zHelp > helpOverMenu.zStart && helpOverMenu.zSettings > helpOverMenu.zStart && helpOverMenu.zHelp < 200 && helpOverMenu.onTop && helpOverMenu.helpOpen === true && helpOverMenu.bodyClass.includes('in-menu'), JSON.stringify(helpOverMenu));
  await shot('desktop-00-handbook.png', 200);
  await page.keyboard.press('Escape');
  await sleep(240);
  const afterEscHelp = await ev(() => ({ helpHidden: document.getElementById('help-modal').hidden, startHidden: document.getElementById('start-menu').hidden, menuOpen: window.__ember.settings().menuOpen, settingsOpen: window.__ember.settings().settingsOpen }));
  check('Escape closes the Handbook first and leaves the start menu open', afterEscHelp.helpHidden && !afterEscHelp.startHidden && afterEscHelp.menuOpen === true && afterEscHelp.settingsOpen === false, JSON.stringify(afterEscHelp));

  await page.locator('#btn-play').click();
  await sleep(800);
  const started = await ev(() => ({
    startHidden: document.getElementById('start-menu').hidden,
    bodyClass: document.body.className,
    topbar: getComputedStyle(document.getElementById('topbar')).display,
    dock: getComputedStyle(document.getElementById('dock')).display,
    settings: window.__ember.settings(),
    snap: { paused: window.__ember.snapshot().paused, speed: window.__ember.snapshot().speed, time: window.__ember.snapshot().time },
    cam: { tx: window.__ember.cam.tx, tz: window.__ember.cam.tz, yaw: window.__ember.cam.yaw, dist: window.__ember.cam.dist },
  }));
  check('Start Building closes the start menu, reveals the HUD and starts the simulation at 1×', started.startHidden && !started.bodyClass.includes('in-menu') && started.topbar !== 'none' && started.dock !== 'none' && started.settings.menuOpen === false && started.snap.paused === false && started.snap.speed === 1 && started.snap.time > 0, JSON.stringify({ startHidden: started.startHidden, bodyClass: started.bodyClass, snap: started.snap }));
  check('camera returns to its default framing after leaving the start menu', Math.abs(started.cam.tx + 0.6) < 1e-6 && Math.abs(started.cam.tz) < 1e-6 && Math.abs(started.cam.yaw - 0.68) < 1e-6 && Math.abs(started.cam.dist - 31) < 1e-6, JSON.stringify(started.cam));

  const savedStart = await ev(() => {
    const raw = localStorage.getItem('embertowns.save.v1');
    const meta = window.__ember.saveMeta();
    return { hasRaw: !!raw, len: raw ? raw.length : 0, meta, engineGrid: window.__ember.snapshot().grid };
  });
  check('Start Building writes an immediate autosave to localStorage (embertowns.save.v1) with save metadata', savedStart.hasRaw && savedStart.len > 500 && !!savedStart.meta && savedStart.meta.grid === 28 && savedStart.meta.mapSize === 'small' && savedStart.meta.coins === 600 && savedStart.meta.buildings === 15 && savedStart.engineGrid === 28, JSON.stringify({ hasRaw: savedStart.hasRaw, len: savedStart.len, meta: savedStart.meta }));

  let s = await snap();
  let p = await probes();
  check('initial snapshot: coins 600, pop 4, jobs 1, water 2/2, 15 buildings', s.coins === 600 && s.pop === 4 && s.jobs === 1 && s.water.required === 2 && s.water.covered === 2 && s.buildings.length === 15, `coins=${s.coins} pop=${s.pop} jobs=${s.jobs} water=${JSON.stringify(s.water)} buildings=${s.buildings.length}`);
  check('world created 15 building views', p.viewCount === 15 && Object.keys(p.views).length === 15, `viewCount=${p.viewCount}`);
  check('traffic walkers active on starter roads', p.traffic.visible > 0, JSON.stringify(p.traffic));
  const hud0 = await ev(() => ({
    coins: document.getElementById('stat-coins').textContent,
    pop: document.getElementById('stat-pop').textContent,
    jobs: document.getElementById('stat-jobs').textContent,
    water: document.getElementById('stat-water').textContent,
    objCount: document.getElementById('objectives-count').textContent,
    goalItems: document.querySelectorAll('#objectives-list .obj-item').length,
    ledgerChips: document.querySelectorAll('#ledger .res-chip').length,
    ledgerOverflow: (() => { const el = document.getElementById('ledger'); return el.scrollWidth - el.clientWidth; })(),
    cards: Array.from(document.querySelectorAll('#dock-cards .build-card')).map((c) => c.dataset.type),
    tabs: Array.from(document.querySelectorAll('#dock-tabs .dock-tab')).map((c) => c.dataset.cat),
    inspectorHidden: document.getElementById('inspector').hidden,
    helpHidden: document.getElementById('help-modal').hidden,
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
  }));
  check('HUD initial values match snapshot', hud0.coins === '600' && hud0.pop === '4 / 8' && hud0.jobs === '4 / 1' && hud0.water === '2 / 2' && hud0.objCount === '0 / 7' && hud0.goalItems === 7, JSON.stringify(hud0));
  check('dock has 9 category tabs in order', hud0.tabs.join(',') === 'farming,extraction,production,livestock,markets,town,roads,zones,land', hud0.tabs.join(','));
  check('farming tab shows Wheat Field, Barley Field, Water Well + Demolish', hud0.cards.join(',') === 'wheat_field,barley_field,well,demolish', hud0.cards.join(','));
  check('ledger lists all 16 resources', hud0.ledgerChips === 16, String(hud0.ledgerChips));
  check('no horizontal overflow on desktop and all 16 ledger chips fit one row', hud0.overflowX <= 0 && hud0.ledgerOverflow <= 1, 'overflowX=' + hud0.overflowX + ' ledgerOverflow=' + hud0.ledgerOverflow);
  await shot('desktop-01-initial.png', 400);

  // ============================================================ 1b. in-game options (gear button, FPS badge, G hotkey)
  await page.locator('#btn-settings').click();
  await sleep(260);
  const gearOpen = await ev(() => ({ hidden: document.getElementById('settings-modal').hidden, open: window.__ember.settings().settingsOpen }));
  check('in-game gear button opens Options over the running town', !gearOpen.hidden && gearOpen.open === true, JSON.stringify(gearOpen));
  await page.locator('#set-showfps').check();
  await sleep(700);
  const fpsOn = await ev(() => {
    const f = document.getElementById('fps-counter');
    const b = f.getBoundingClientRect();
    return { hidden: f.hidden, display: getComputedStyle(f).display, text: f.textContent, fps: window.__ember.settings().fps, preset: window.__ember.settings().preset, showFps: window.__ember.settings().showFps, rect: { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }, vw: innerWidth };
  });
  check('Show FPS counter displays the live FPS badge in the top bar', fpsOn.hidden === false && fpsOn.display !== 'none' && /\d+ FPS/.test(fpsOn.text) && fpsOn.showFps === true && fpsOn.fps >= 1 && fpsOn.rect.w > 20 && fpsOn.rect.x >= 0 && fpsOn.rect.x + fpsOn.rect.w <= fpsOn.vw, JSON.stringify(fpsOn));
  await shot('desktop-00-ingame-options.png', 200);
  await page.locator('#btn-settings-reset').click();
  await sleep(300);
  const resetGame = await ev(() => ({ preset: window.__ember.settings().preset, showFps: window.__ember.settings().showFps, fpsHidden: document.getElementById('fps-counter').hidden, shadowSize: window.__ember.settings().runtime.shadowSize }));
  check('Reset defaults restores the RTX 3060 preset and hides the FPS badge', resetGame.preset === 'rtx3060' && resetGame.showFps === false && resetGame.fpsHidden === true && resetGame.shadowSize === 2048, JSON.stringify(resetGame));
  await page.keyboard.press('Escape');
  await sleep(220);
  const gearClosed = await ev(() => ({ hidden: document.getElementById('settings-modal').hidden, open: window.__ember.settings().settingsOpen }));
  check('Escape closes the in-game Options dialog', gearClosed.hidden === true && gearClosed.open === false, JSON.stringify(gearClosed));
  await page.keyboard.press('g');
  await sleep(220);
  const gKeyOpen = await ev(() => window.__ember.settings().settingsOpen);
  check('G hotkey opens Options in-game', gKeyOpen === true);
  await page.keyboard.press('Escape');
  await sleep(220);

  // ============================================================ 2. pause / speed
  await page.keyboard.press('Space');
  await sleep(260);
  s = await snap();
  check('Space pauses simulation', s.paused === true, 'paused=' + s.paused);
  check('pause button highlighted while paused', (await ev(() => document.querySelector('.speed-btn.is-active')?.dataset.speed)) === '0');
  await sleep(900);
  const sFrozen = await snap();
  check('simulation time frozen while paused', sFrozen.time === s.time, `${s.time} -> ${sFrozen.time}`);
  await page.locator('.speed-btn[data-speed="4"]').click();
  await sleep(650);
  const s4 = await snap();
  check('4x speed button resumes simulation at 4x', s4.paused === false && s4.speed === 4 && s4.time > sFrozen.time, `paused=${s4.paused} speed=${s4.speed} dt=${round(s4.time - sFrozen.time)}`);
  check('4x button is the active speed chip', (await ev(() => document.querySelector('.speed-btn.is-active')?.dataset.speed)) === '4');
  await page.keyboard.press('Space');
  await sleep(260);
  s = await snap();
  check('Space pauses again', s.paused === true, 'paused=' + s.paused);

  // ============================================================ 3. camera controls
  const cam0 = await ev(() => ({ tx: window.__ember.cam.tx, tz: window.__ember.cam.tz, yaw: window.__ember.cam.yaw, pitch: window.__ember.cam.pitch, dist: window.__ember.cam.dist }));
  await page.mouse.move(1130, 600);
  await page.mouse.down();
  await page.mouse.move(1000, 570, { steps: 6 });
  await page.mouse.up();
  await sleep(220);
  const cam1 = await ev(() => ({ tx: window.__ember.cam.tx, tz: window.__ember.cam.tz, yaw: window.__ember.cam.yaw, pitch: window.__ember.cam.pitch, dist: window.__ember.cam.dist }));
  check('left-drag pans the map', Math.abs(cam1.tx - cam0.tx) + Math.abs(cam1.tz - cam0.tz) > 0.15, `t=(${round(cam0.tx)},${round(cam0.tz)}) -> (${round(cam1.tx)},${round(cam1.tz)})`);
  check('left-drag pan does not rotate camera', Math.abs(cam1.yaw - cam0.yaw) < 1e-6 && Math.abs(cam1.pitch - cam0.pitch) < 1e-6);
  await page.mouse.move(900, 520);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(985, 500, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  await sleep(220);
  const cam2 = await ev(() => ({ tx: window.__ember.cam.tx, tz: window.__ember.cam.tz, yaw: window.__ember.cam.yaw, pitch: window.__ember.cam.pitch, dist: window.__ember.cam.dist }));
  check('right-drag rotates camera', Math.abs(cam2.yaw - cam1.yaw) > 0.02, `yaw ${round(cam1.yaw)} -> ${round(cam2.yaw)}`);
  await page.mouse.move(900, 500);
  await page.mouse.wheel(0, -260);
  await sleep(240);
  const cam3 = await ev(() => ({ tx: window.__ember.cam.tx, tz: window.__ember.cam.tz, yaw: window.__ember.cam.yaw, pitch: window.__ember.cam.pitch, dist: window.__ember.cam.dist }));
  check('mouse wheel zooms in', cam3.dist < cam2.dist - 0.5, `dist ${round(cam2.dist)} -> ${round(cam3.dist)}`);
  await page.locator('#camera-controls [data-cam="rotl"]').click();
  await sleep(150);
  const cam4 = await ev(() => window.__ember.cam.yaw);
  check('rotate-left camera button turns view', cam4 < cam3.yaw - 0.2, `yaw ${round(cam3.yaw)} -> ${round(cam4)}`);
  await page.locator('#camera-controls [data-cam="zoomin"]').click();
  await sleep(150);
  const cam5 = await ev(() => window.__ember.cam.dist);
  check('zoom-in camera button zooms', cam5 < cam3.dist - 0.5, `dist ${round(cam3.dist)} -> ${round(cam5)}`);
  await page.locator('#camera-controls [data-cam="home"]').click();
  await sleep(150);
  const camH = await ev(() => ({ tx: window.__ember.cam.tx, tz: window.__ember.cam.tz, yaw: window.__ember.cam.yaw, pitch: window.__ember.cam.pitch, dist: window.__ember.cam.dist }));
  check('home button resets camera', Math.abs(camH.tx + 0.6) < 1e-6 && Math.abs(camH.tz) < 1e-6 && Math.abs(camH.yaw - 0.68) < 1e-6 && Math.abs(camH.dist - 31) < 1e-6, JSON.stringify(camH));
  await sleep(1100);

  // ============================================================ 4. house inspector + yards
  s = await snap();
  const houses = s.buildings.filter((b) => b.type === 'house');
  const house1 = houses[0].id;
  const house2 = houses[1].id;
  const selH1 = await selectByClick(house1, [1.0, 1.6, 0.6, 2.0]);
  check('clicking a house selects it', !!selH1 && (await ev(() => window.__ember.probes().selected)) === house1, selH1 ? `hit at y=${selH1.y}` : 'no click selected the house');
  let insp = await readInspector();
  check('house inspector opens with title House and 3 yard choices', !insp.hidden && insp.title === 'House' && insp.addonCards.length === 3 && insp.addonCards.map((c) => c.replace(/[*!]/g, '')).join(',') === 'coop,garden,pig_stall', JSON.stringify(insp.addonCards));
  check('house inspector lists Yard - choose one', insp.text.includes('Yard — choose one'), insp.text.slice(0, 90));
  await shot('desktop-02-house-inspector.png');

  let before = await snap();
  await page.locator("#inspector [data-action='addon'][data-addon='coop']").click();
  await sleep(180);
  await adv(0.15);
  s = await snap();
  let hb = s.buildings.find((b) => b.id === house1);
  check('clicking Chicken Coop adds coop and charges 30 coins', hb.addon === 'coop' && s.coins === before.coins - 30, `addon=${hb.addon} coins ${before.coins}->${s.coins}`);
  check('goal add a yard to a house completes', s.goals.find((g) => g.id === 'addon').done === true, JSON.stringify(s.goals.filter((g) => g.done).map((g) => g.id)));
  p = await probes();
  check('coop model visible, garden & pig stall hidden', p.views[house1].coopVisible === true && p.views[house1].gardenVisible === false && p.views[house1].pigVisible === false, JSON.stringify({ coop: p.views[house1].coopVisible, garden: p.views[house1].gardenVisible, pig: p.views[house1].pigVisible }));
  const chickenSamples = [p.views[house1].chickenX];
  await adv(0.9);
  chickenSamples.push((await probes()).views[house1].chickenX);
  await adv(1.1);
  chickenSamples.push((await probes()).views[house1].chickenX);
  check('coop chicken moves over time', varies(chickenSamples), chickenSamples.map(round).join(', '));
  insp = await readInspector();
  check('inspector marks Coop active', insp.addonCards.includes('coop*') && insp.text.includes('Clear yard'), JSON.stringify(insp.addonCards));
  await shot('desktop-03-house-coop-active.png');

  // second house: garden -> pig stall -> clear
  const selH2 = await selectByClick(house2, [1.0, 1.6, 0.6, 2.0]);
  check('second starter house selectable', !!selH2, selH2 ? `y=${selH2.y}` : 'no');
  before = await snap();
  await page.locator("#inspector [data-action='addon'][data-addon='garden']").click();
  await sleep(180);
  await adv(0.15);
  s = await snap();
  let hb2 = s.buildings.find((b) => b.id === house2);
  p = await probes();
  check('clicking Vegetable Garden adds garden for 20 coins', hb2.addon === 'garden' && s.coins === before.coins - 20, `addon=${hb2.addon} coins ${before.coins}->${s.coins}`);
  check('garden model visible, coop & pig stall hidden', p.views[house2].gardenVisible === true && p.views[house2].coopVisible === false && p.views[house2].pigVisible === false);
  const plantSamples = [p.views[house2].plantedZ];
  await adv(0.8);
  plantSamples.push((await probes()).views[house2].plantedZ);
  await adv(0.7);
  plantSamples.push((await probes()).views[house2].plantedZ);
  check('garden plants sway over time', varies(plantSamples), plantSamples.map(round).join(', '));

  before = await snap();
  await page.locator("#inspector [data-action='addon'][data-addon='pig_stall']").click();
  await sleep(180);
  await adv(0.15);
  s = await snap();
  hb2 = s.buildings.find((b) => b.id === house2);
  p = await probes();
  check('switching to Pig Stall pays 35 coins and replaces garden', hb2.addon === 'pig_stall' && s.coins === before.coins - 35, `addon=${hb2.addon} coins ${before.coins}->${s.coins}`);
  check('pig stall model visible, garden & coop hidden', p.views[house2].pigVisible === true && p.views[house2].gardenVisible === false && p.views[house2].coopVisible === false);
  const pigSamples = [p.views[house2].pigX];
  await adv(0.9);
  pigSamples.push((await probes()).views[house2].pigX);
  await adv(0.9);
  pigSamples.push((await probes()).views[house2].pigX);
  check('pig stall pig wanders over time', varies(pigSamples), pigSamples.map(round).join(', '));
  await shot('desktop-04-house-pig-stall.png');

  before = await snap();
  await page.locator("#inspector [data-action='addon'][data-addon='none']").click();
  await sleep(180);
  await adv(0.15);
  s = await snap();
  hb2 = s.buildings.find((b) => b.id === house2);
  p = await probes();
  check('Clear yard is free and hides all yard models', hb2.addon === 'none' && s.coins === before.coins && !p.views[house2].coopVisible && !p.views[house2].gardenVisible && !p.views[house2].pigVisible, `addon=${hb2.addon} coins ${before.coins}->${s.coins}`);

  await page.locator('#inspector .insp-close').click();
  await sleep(220);
  insp = await readInspector();
  check('inspector close button closes panel and deselects', insp.hidden && (await ev(() => window.__ember.probes().selected)) === null);
  // ============================================================ 5. production chain
  s = await snap();
  if (!s.paused) { await page.keyboard.press('Space'); await sleep(240); }

  const field = await place('wheat_field', 5, 15);
  await sleep(140);
  let goalToasts = (await toasts()).filter((t) => t.cls.includes('tone-goal'));
  check('placing Wheat Field completes Sow a crop field goal with a toast', goalToasts.some((t) => t.text.includes('Sow a crop field')), goalToasts.map((t) => t.text).join(' | '));
  s = await snap();
  check('water stats include the new field (3 of 3 covered)', s.water.required === 3 && s.water.covered === 3, JSON.stringify(s.water));
  check('objectives panel shows 2 completed requests (yard + field)', (await ev(() => document.getElementById('objectives-count').textContent)) === '2 / 7', await ev(() => document.getElementById('objectives-count').textContent));

  const mill = await place('mill', 13, 16);
  const bakery = await place('bakery', 15, 16);
  await sleep(140);
  goalToasts = (await toasts()).filter((t) => t.cls.includes('tone-goal'));
  check('placing Mill + Bakery completes Raise a Mill and a Bakery goal', goalToasts.some((t) => t.text.includes('Raise a Mill and a Bakery')), goalToasts.map((t) => t.text).join(' | '));
  const store = await place('general_store', 10, 16);
  s = await snap();
  const millB = s.buildings.find((b) => b.id === mill.id);
  const bakeryB = s.buildings.find((b) => b.id === bakery.id);
  const storeB = s.buildings.find((b) => b.id === store.id);
  check('chain buildings are road-connected and working', millB.roadOk && millB.active && bakeryB.roadOk && bakeryB.active && storeB.roadOk && storeB.active, `mill=${millB.status} | bakery=${bakeryB.status} | store=${storeB.status}`);
  check('mill started a flour batch from starter grain', millB.pending && millB.recipe === 'wheat' && millB.status.startsWith('Milling'), `${millB.recipe} / ${millB.status}`);
  check('bakery started a batch from starter flour', bakeryB.pending && (bakeryB.recipe === 'bread' || bakeryB.recipe === 'cake') && bakeryB.status.startsWith('Baking'), `${bakeryB.recipe} / ${bakeryB.status}`);
  check('objectives panel shows 3 completed requests (yard, field, mill + bakery)', (await ev(() => document.getElementById('objectives-count').textContent)) === '3 / 7', await ev(() => document.getElementById('objectives-count').textContent));

  // invalid placement is rejected without charge
  before = await snap();
  {
    const pt = await ev(() => window.__ember.screenOfWorld(12 - 14, 10 - 14, 0.08));
    await page.mouse.move(pt.x, pt.y);
    await sleep(380);
    const gBad = await ghost();
    await page.mouse.click(pt.x, pt.y, { button: 'left' });
    await sleep(280);
    const sAfter = await snap();
    const warns = (await toasts()).filter((t) => t.cls.includes('tone-warn'));
    check('placing on occupied ground is rejected without charge', !!gBad && gBad.valid === false && sAfter.coins === before.coins && sAfter.buildings.length === before.buildings.length && warns.some((t) => t.text.includes('occupied')), `ghost=${JSON.stringify(gBad)} warns=${warns.map((t) => t.text).join(' | ')}`);
  }
  // right-click cancels the active tool
  await page.mouse.move(1160, 600);
  await sleep(150);
  await page.mouse.click(1160, 600, { button: 'right' });
  await sleep(260);
  check('right-click cancels the build tool', (await activeTool()) === null && (await ghost()) === null && (await ev(() => document.getElementById('tool-hint').hidden)) === true, 'tool=' + (await activeTool()));

  // ============================================================ 6. animated production chain
  const sampleKeys = async (id, keys) => {
    const out = {};
    for (const k of keys) out[k] = [];
    let pr = await probes();
    for (const k of keys) out[k].push(pr.views[id] ? pr.views[id][k] : undefined);
    for (const st of [0.7, 0.95]) {
      await adv(st);
      pr = await probes();
      for (const k of keys) out[k].push(pr.views[id] ? pr.views[id][k] : undefined);
    }
    return out;
  };
  const thStarter = s.buildings.find((b) => b.type === 'town_hall').id;
  const chainAnim = {};
  for (const [name, id, keys] of [
    ['mill', mill.id, ['rotorAngle', 'rotorSpeed']],
    ['bakery', bakery.id, ['pinX', 'ovenGlow', 'bakerArm', 'flagZ']],
    ['general_store', store.id, ['flagZ', 'signAngle', 'goodsY', 'merchantArm', 'shopperX']],
    ['wheat_field', field.id, ['growth', 'rowTilt', 'rowScaleY', 'scareAngle']],
    ['town_hall', thStarter, ['bellAngle', 'handAngle', 'flagVertZ']],
  ]) {
    const smp = await sampleKeys(id, keys);
    chainAnim[name] = smp;
    for (const k of keys) {
      const vals = smp[k];
      if (k === 'rotorSpeed') {
        const last = vals[vals.length - 1];
        check('mill rotor speeds up while grinding', varies(vals) && typeof last === 'number' && last > 1.8, vals.map(round).join(', '));
      } else if (k === 'ovenGlow') {
        const maxV = Math.max(...vals.filter((v) => typeof v === 'number'));
        check('bakery oven glows and pulses while baking', varies(vals) && maxV > 1.2, vals.map(round).join(', '));
      } else {
        check(`${name} ${k} animates`, varies(vals), vals.map(round).join(', '));
      }
    }
  }
  report.animationChain = chainAnim;

  // ============================================================ 7. economy advance
  before = await snap();
  const trafA = (await probes()).traffic;
  await adv(1.2);
  const trafB = (await probes()).traffic;
  check('road traffic walkers move along roads', trafB.visible > 0 && Math.abs(trafB.x - trafA.x) + Math.abs(trafB.z - trafA.z) > 0.05, `${JSON.stringify(trafA)} -> ${JSON.stringify(trafB)}`);
  await adv(46);
  s = await snap();
  report.resourcesAfterChain = { coins: s.coins, coinsBefore: before.coins, soldTotal: s.soldTotal, resources: s.resources, goals: s.goals.map((g) => g.id + ':' + g.done) };
  check('economy runs: goods sold and coins earned after advancing 46s', s.soldTotal >= 5 && s.coins > before.coins, `sold=${s.soldTotal} coins ${before.coins}->${s.coins}`);
  check('goal Sell goods to the town completes', s.goals.find((g) => g.id === 'first_sale').done === true);
  check('production chain stocks bread and cake', s.resources.bread > 0 && s.resources.cake >= 1, `bread=${s.resources.bread} cake=${s.resources.cake} flour=${s.resources.flour} eggs=${s.resources.eggs} wheat=${s.resources.wheat}`);
  goalToasts = (await toasts()).filter((t) => t.cls.includes('tone-goal'));
  check('goal toast for first sale was raised', goalToasts.some((t) => t.text.includes('Sell goods to the town')), goalToasts.map((t) => t.text).join(' | '));
  check('objectives panel shows 4 completed requests', (await ev(() => document.getElementById('objectives-count').textContent)) === '4 / 7', await ev(() => document.getElementById('objectives-count').textContent));

  // ============================================================ 8. bakery inspector + recipe modes
  const selBak = await selectByClick(bakery.id, [1.2, 1.8, 0.6, 2.2]);
  check('clicking the bakery opens its inspector', !!selBak, selBak ? 'y=' + selBak.y : 'no click selected the bakery');
  insp = await readInspector();
  check('bakery inspector has recipe controls Auto/Bread/Cake', insp.title === 'Bakery' && insp.segButtons.join(',') === 'auto*,bread,cake' && insp.text.includes('Bread: 2 flour'), JSON.stringify(insp.segButtons));
  await adv(6);
  await page.locator("#inspector [data-action='recipe'][data-mode='cake']").click();
  await sleep(170);
  await adv(0.4);
  s = await snap();
  let bak = s.buildings.find((b) => b.id === bakery.id);
  if (bak.recipe !== 'cake') {
    await adv(8);
    await adv(0.1);
    s = await snap();
    bak = s.buildings.find((b) => b.id === bakery.id);
  }
  insp = await readInspector();
  check('selecting Cake mode sets bakeryMode=cake and bakes a cake', bak.bakeryMode === 'cake' && bak.recipe === 'cake' && bak.status === 'Baking cake' && insp.segButtons.includes('cake*'), `mode=${bak.bakeryMode} recipe=${bak.recipe} status=${bak.status} seg=${JSON.stringify(insp.segButtons)}`);
  const cakeCycles = bak.cycles;
  const cakeProduced = bak.totalProduced;
  await adv(7);
  s = await snap();
  bak = s.buildings.find((b) => b.id === bakery.id);
  check('cake batch finishes in cake mode', bak.cycles > cakeCycles && bak.totalProduced > cakeProduced, `cycles ${cakeCycles}->${bak.cycles} produced ${cakeProduced}->${bak.totalProduced}`);
  await shot('desktop-05-bakery-inspector.png');

  await page.locator("#inspector [data-action='recipe'][data-mode='bread']").click();
  await sleep(170);
  await adv(0.4);
  s = await snap();
  bak = s.buildings.find((b) => b.id === bakery.id);
  if (bak.recipe !== 'bread') {
    await adv(8);
    await adv(0.1);
    s = await snap();
    bak = s.buildings.find((b) => b.id === bakery.id);
  }
  check('Bread mode bakes bread', bak.bakeryMode === 'bread' && bak.recipe === 'bread', `mode=${bak.bakeryMode} recipe=${bak.recipe} status=${bak.status}`);
  await page.locator("#inspector [data-action='recipe'][data-mode='auto']").click();
  await sleep(170);
  s = await snap();
  bak = s.buildings.find((b) => b.id === bakery.id);
  insp = await readInspector();
  check('Auto mode can be re-selected', bak.bakeryMode === 'auto' && insp.segButtons.includes('auto*'), JSON.stringify(insp.segButtons));
  await page.keyboard.press('Escape');
  await sleep(240);
  check('Escape deselects the building and closes the inspector', (await readInspector()).hidden === true && (await ev(() => window.__ember.probes().selected)) === null);

  // ============================================================ 9a. well inspector (coverage only)
  s = await snap();
  const well1 = s.buildings.find((b) => b.type === 'well').id;
  const selWell = await selectByClick(well1, [0.7, 1.2, 1.6, 0.4]);
  check('clicking the starter well opens its inspector', !!selWell, selWell ? 'y=' + selWell.y : 'no click selected the well');
  insp = await readInspector();
  p = await probes();
  check('well inspector explains coverage-only water and lists supplied buildings', insp.title === 'Water Well' && insp.text.includes('Coverage only') && insp.text.includes('Supplied within 6 tiles') && insp.text.includes('Wheat Field') && insp.text.includes('House'), insp.text.slice(0, 280));
  check('well selection shows coverage radius overlay', p.coverageVisible === true, 'coverageVisible=' + p.coverageVisible);
  await shot('desktop-06-well-inspector.png');
  await page.keyboard.press('Escape');
  await sleep(240);
  p = await probes();
  check('deselecting the well hides the coverage overlay', p.coverageVisible === false && p.selected === null);

  // ============================================================ 9b. town hall protection
  const selTH = await selectByClick(thStarter, [1.6, 2.4, 1.0, 2.8, 0.6]);
  check('clicking the Town Hall opens its inspector', !!selTH, selTH ? 'y=' + selTH.y : 'no click selected the Town Hall');
  insp = await readInspector();
  check('Town Hall is a protected landmark with demolish disabled', insp.title === 'Town Hall' && insp.demolishDisabled === true && insp.demolishText.includes('Protected landmark') && !insp.actions.some((a) => a.startsWith('demolish')), insp.demolishText);
  await page.keyboard.press('Escape');
  await sleep(240);

  // ============================================================ 9c. rotation, gatehouse, demolish, walls
  const gate = await place('gatehouse', 8, 10, 1, { screenshotGhost: 'desktop-07-gatehouse-ghost.png' });
  check('R rotated the gatehouse placement to a 1x2 footprint', !!gate && gate.rot === 1 && gate.w === 1 && gate.d === 2, gate ? `rot=${gate.rot} ${gate.w}x${gate.d}` : 'not built');

  await page.keyboard.press('x');
  await sleep(220);
  check('X activates the demolish tool', (await activeTool()) === 'demolish' && (await ev(() => document.getElementById('tool-hint').hidden)) === false, 'tool=' + (await activeTool()));
  {
    const pt = await ev((id) => window.__ember.screenOfBuilding(id, 1.2), gate.id);
    await page.mouse.move(pt.x, pt.y);
    await sleep(420);
    const gD = await ghost();
    check('demolish ghost targets the hovered gatehouse', !!gD && gD.tool === 'demolish' && gD.gx === 8 && gD.gz === 10 && gD.w === 1 && gD.d === 2, JSON.stringify(gD));
    await shot('desktop-08-demolish-ghost.png', 150);
    const beforeD = await snap();
    await page.mouse.click(pt.x, pt.y, { button: 'left' });
    await sleep(320);
    const sAfter = await snap();
    const removedOk = !sAfter.buildings.some((b) => b.id === gate.id);
    const tD = await toasts();
    check('clicking with demolish tool removes gatehouse and refunds 24 coins (40%)', removedOk && sAfter.coins === beforeD.coins + 24 && tD.some((t) => t.text.includes('demolished') && t.text.includes('+24')), `coins ${beforeD.coins}->${sAfter.coins} toasts=${tD.map((t) => t.text).join(' | ')}`);
  }
  {
    const pt = await ev((id) => window.__ember.screenOfBuilding(id, 1.4), thStarter);
    await page.mouse.move(pt.x, pt.y);
    await sleep(420);
    const gT = await ghost();
    const beforeT = await snap();
    await page.mouse.click(pt.x, pt.y, { button: 'left' });
    await sleep(320);
    const sAfter = await snap();
    const tT = await toasts();
    check('demolish tool refuses to remove the Town Hall', !!gT && gT.tool === 'demolish' && gT.gx === 11 && gT.gz === 8 && sAfter.buildings.some((b) => b.type === 'town_hall') && sAfter.coins === beforeT.coins && tT.some((t) => t.text.includes('Town Hall') && t.cls.includes('tone-warn')), `ghost=${JSON.stringify(gT)} toasts=${tT.map((t) => t.text).join(' | ')}`);
  }
  await page.mouse.move(1160, 600);
  await sleep(140);
  await page.mouse.click(1160, 600, { button: 'right' });
  await sleep(240);
  check('right-click cancels the demolish tool', (await activeTool()) === null);

  // drag-paint a road column with the real mouse
  const roadTool = await pickTool('road');
  const roadCells = [[8, 10], [8, 11], [8, 12], [8, 13], [8, 14]];
  const beforeRoad = await snap();
  const first = await ev(([gx, gz]) => window.__ember.screenOfCell(gx, gz, 0.08), roadCells[0]);
  await page.mouse.move(first.x, first.y);
  await sleep(180);
  await page.mouse.down();
  await sleep(130);
  for (let i = 1; i < roadCells.length; i++) {
    const pt = await ev(([gx, gz]) => window.__ember.screenOfCell(gx, gz, 0.08), roadCells[i]);
    await page.mouse.move(pt.x, pt.y, { steps: 2 });
    await sleep(170);
  }
  await page.mouse.up();
  await sleep(280);
  s = await snap();
  const newRoads = roadCells.filter(([gx, gz]) => s.buildings.some((b) => b.type === 'road' && b.gx === gx && b.gz === gz));
  check('dragging with the Road tool paints a column of 5 connected roads', roadTool === 'road' && newRoads.length === 5 && s.coins === beforeRoad.coins - 20, `placed=${newRoads.length}/5 coins ${beforeRoad.coins}->${s.coins}`);
  {
    const prDrag = await probes();
    const top = roadProbeOf(prDrag, s, 8, 10);
    const mid = roadProbeOf(prDrag, s, 8, 11);
    const low = roadProbeOf(prDrag, s, 8, 14);
    check('freshly dragged road auto-shapes into dead-ends and a straight run', top && top.kind === 'end' && top.mask === 4 && mid && mid.kind === 'straight' && mid.mask === 5 && low && low.kind === 'end' && low.mask === 1, JSON.stringify({ top, mid, low }));
  }
  await page.keyboard.press('Escape');
  await sleep(240);
  check('Escape cancels the road tool', (await activeTool()) === null);

  // ============================================================ 9d. help modal
  await page.locator('#btn-help').click();
  await sleep(260);
  const helpOpen = await ev(() => ({ hidden: document.getElementById('help-modal').hidden, title: document.querySelector('#help-title')?.textContent ?? '', text: document.getElementById('help-modal').textContent || '' }));
  check('Help button opens the handbook modal with controls, chains, townsfolk, school and park', helpOpen.hidden === false && helpOpen.text.includes('Controls') && helpOpen.text.includes('Production chains') && helpOpen.text.includes('coverage only') && helpOpen.text.includes('connector path') && helpOpen.text.includes('Townsfolk, school & park') && helpOpen.text.includes('2 seats each'), helpOpen.title);
  await shot('desktop-09-help.png');
  await page.keyboard.press('Escape');
  await sleep(240);
  check('Escape closes the help modal', await ev(() => document.getElementById('help-modal').hidden === true));

  // ============================================================ 10. showcase town with all 21 building types
  // collapse the requests panel first so the left side of the map is clear for placement clicks
  await page.locator('#objectives-head').click();
  await sleep(300);
  await earned(520, 'showcase start');

  const placeRoadCells = async (cells) => {
    const t = await pickTool('road');
    if (t !== 'road') { check('road tool selected for showcase roads', false, 'tool=' + t); return; }
    for (const [gx, gz] of cells) {
      const sNow = await snap();
      if (sNow.coins < 4) await earned(sNow.coins + 8, 'road');
      const pt = await moveToFootprint(gx, gz, 1, 1);
      await page.mouse.click(pt.x, pt.y, { button: 'left' });
      await sleep(170);
    }
    const sEnd = await snap();
    const missing = cells.filter(([gx, gz]) => !sEnd.buildings.some((b) => b.type === 'road' && b.gx === gx && b.gz === gz));
    check(`showcase roads placed (${cells.length} cells)`, missing.length === 0, missing.length ? 'missing ' + JSON.stringify(missing) : 'all present');
  };
  const roadPlan = [];
  for (let z = 8; z <= 16; z++) roadPlan.push([4, z]);
  roadPlan.push([8, 8], [8, 9], [5, 11], [6, 11], [7, 11], [9, 14], [10, 14], [11, 14], [16, 15], [17, 15], [18, 15], [19, 15], [20, 15], [21, 15], [22, 15], [4, 17], [4, 18]);
  // junctions: west arm turns (8,11) into a T; [7,14] + [8,15] complete a 4-way cross at (8,14); [9,15] adds a corner and a T at (9,14)
  roadPlan.push([7, 14], [8, 15], [9, 15]);
  await placeRoadCells(roadPlan);
  await page.keyboard.press('Escape');
  await sleep(200);
  {
    const prRoads = await probes();
    const sRoads = await snap();
    const roadExpect = [
      [12, 11, 'end', 4], [12, 12, 'straight', 5], [12, 15, 't', 7], [13, 15, 'straight', 10], [15, 15, 'straight', 10],
      [8, 8, 'end', 4], [8, 11, 't', 13], [8, 14, 'cross', 15], [7, 14, 'end', 2], [8, 15, 'corner', 3], [9, 15, 'corner', 9],
      [4, 8, 'end', 4], [4, 11, 't', 7], [5, 11, 'straight', 10], [9, 14, 't', 14], [11, 14, 'straight', 10], [4, 18, 'end', 1], [22, 15, 'end', 8],
    ];
    const roadMiss = roadExpect.filter(([gx, gz, kind, mask]) => {
      const p = roadProbeOf(prRoads, sRoads, gx, gz);
      return !p || p.kind !== kind || p.mask !== mask;
    }).map(([gx, gz, kind, mask]) => `${gx},${gz} want ${kind}:${mask} got ${JSON.stringify(roadProbeOf(prRoads, sRoads, gx, gz))}`);
    check('road tiles auto-place T-junction, 4-way cross, corner, straight and dead-end models from their neighbours', roadMiss.length === 0, roadMiss.length ? roadMiss.join(' | ') : `${roadExpect.length} tiles ok`);
    const roadAll = await ev(() => {
      const e = window.__ember;
      const p = e.probes();
      const sn = e.snapshot();
      const roads = sn.buildings.filter((b) => b.type === 'road');
      const set = new Set(roads.map((b) => b.gx + ',' + b.gz));
      let bad = 0;
      const kinds = {};
      for (const b of roads) {
        const v = p.views[b.id];
        if (!v || typeof v.roadMask !== 'number') { bad += 1; continue; }
        const want = (set.has(b.gx + ',' + (b.gz - 1)) ? 1 : 0) | (set.has((b.gx + 1) + ',' + b.gz) ? 2 : 0) | (set.has(b.gx + ',' + (b.gz + 1)) ? 4 : 0) | (set.has((b.gx - 1) + ',' + b.gz) ? 8 : 0);
        if (v.roadMask !== want) bad += 1;
        kinds[v.roadKind] = (kinds[v.roadKind] || 0) + 1;
      }
      return { total: roads.length, bad, kinds };
    });
    check('every road tile model matches its live neighbour mask', roadAll.total >= 45 && roadAll.bad === 0 && roadAll.kinds.cross >= 1 && roadAll.kinds.t >= 4 && roadAll.kinds.corner >= 1 && roadAll.kinds.straight >= 10 && roadAll.kinds.end >= 6, JSON.stringify(roadAll));
  }

  // ---- road ghost preview: hovering the Road tool must show the junction shape BEFORE painting
  {
    const roadSel = await pickTool('road');
    await panCamera(-6.0, 0.0);
    // free cells beside the showcase roads: dead-ends and corners against the existing network
    const staticCells = [[3, 11], [8, 16], [11, 15], [7, 13]];
    const staticGhosts = [];
    for (const [gx, gz] of staticCells) staticGhosts.push(await hoverRoadGhost(gx, gz));
    check('road tool ghost previews the dead-end and corner it would add beside existing roads', roadSel === 'road' && staticGhosts.every(ghostOk) && staticGhosts.some((r) => r.wantKind === 'end') && staticGhosts.some((r) => r.wantKind === 'corner'), JSON.stringify(staticGhosts.map((r) => ({ at: r.gx + ',' + r.gz, want: r.wantKind + ':' + r.wantMask, got: r.shape ? r.shape.roadKind + ':' + r.shape.roadMask : null, valid: r.ghost ? r.ghost.valid : null }))));

    // build a temporary set of road arms in an open corner to preview isolated, T-junction and 4-way cross ghosts
    await panCamera(-8.5, 9.5);
    const clickRoadCell = async (gx, gz) => {
      const pt = await moveToFootprint(gx, gz, 1, 1);
      await page.mouse.click(pt.x, pt.y, { button: 'left' });
      await sleep(220);
    };
    const iso = await hoverRoadGhost(5, 23);
    await clickRoadCell(5, 22);
    await clickRoadCell(4, 23);
    await clickRoadCell(5, 24);
    const tGhost = await hoverRoadGhost(5, 23);
    const cornerGhost = await hoverRoadGhost(4, 22);
    await clickRoadCell(6, 23);
    const crossGhost = await hoverRoadGhost(5, 23);
    const built = await snap();
    const armCells = [[5, 22], [4, 23], [5, 24], [6, 23]];
    const armsOk = armCells.every(([gx, gz]) => built.buildings.some((b) => b.type === 'road' && b.gx === gx && b.gz === gz));
    check('road tool ghost previews isolated, T-junction and open 4-way cross shapes before painting', iso.wantMask === 0 && ghostOk(iso) && tGhost.wantKind === 't' && tGhost.wantMask === 13 && ghostOk(tGhost) && cornerGhost.wantKind === 'corner' && cornerGhost.wantMask === 6 && ghostOk(cornerGhost) && crossGhost.wantKind === 'cross' && crossGhost.wantMask === 15 && ghostOk(crossGhost) && armsOk, JSON.stringify({ iso: iso.shape, t: tGhost.shape, corner: cornerGhost.shape, cross: crossGhost.shape, armsOk }));

    // clean up the temporary arms through the demolish tool
    await page.keyboard.press('x');
    await sleep(220);
    for (const [gx, gz] of armCells) {
      const pt = await moveToFootprint(gx, gz, 1, 1);
      await page.mouse.click(pt.x, pt.y, { button: 'left' });
      await sleep(240);
    }
    await page.keyboard.press('Escape');
    await sleep(220);
    const afterGhostTest = await snap();
    const leftArms = armCells.filter(([gx, gz]) => afterGhostTest.buildings.some((b) => b.type === 'road' && b.gx === gx && b.gz === gz));
    const prClean = await probes();
    check('temporary ghost-test roads are demolished cleanly', leftArms.length === 0 && prClean.ghost.roadMask === null && prClean.ghost.visible === false, `left=${JSON.stringify(leftArms)} ghost=${JSON.stringify(prClean.ghost)}`);
    await page.locator('#camera-controls [data-cam="home"]').click();
    await sleep(1500);
  }

  await earned(60, 'second well');
  const well2 = await place('well', 5, 13);
  await earned(150, 'sheep farm');
  const sheep = await place('sheep_farm', 1, 8);
  await earned(170, 'cattle farm');
  const cattle = await place('cattle_farm', 5, 8);
  await earned(150, 'pig farm');
  const pig = await place('pig_farm', 1, 12);
  await earned(170, 'slaughterhouse');
  const slaughter = await place('slaughterhouse', 17, 16);
  await earned(130, 'meat market');
  const meatMkt = await place('meat_market', 19, 16);
  await earned(200, 'community market');
  const comm = await place('community_market', 20, 13);
  await earned(60, 'street vendor');
  const vendor = await place('street_vendor', 15, 14);
  await earned(100, 'storage');
  const storage = await place('storage', 17, 13);
  await earned(90, 'house 3');
  const house3 = await place('house', 2, 15);
  await earned(90, 'house 4');
  const house4 = await place('house', 9, 10);
  await earned(60, 'barley field');
  const barley = await place('barley_field', 8, 17, 1);
  await earned(60, 'third well');
  // pan the camera to the eastern quarter so the ghost lands in clear view (home view puts it behind the dock)
  await panCamera(8.2, 3.2);
  const well3 = await place('well', 23, 15);
  await earned(130, 'school');
  const schoolBld = await place('school', 21, 16);
  await page.locator('#camera-controls [data-cam="home"]').click();
  await sleep(1500);
  await earned(100, 'park');
  const parkBld = await place('park', 1, 17);
  await earned(70, 'gatehouse');
  const gate2 = await place('gatehouse', 12, 19);
  const wallCells = [[11, 19], [14, 19], [15, 19], [16, 19]];
  {
    await earned(45, 'walls');
    const t = await pickTool('wall');
    let validCount = 0;
    for (const [gx, gz] of wallCells) {
      const pt = await moveToFootprint(gx, gz, 1, 1);
      const gW = await ghost();
      if (gW && gW.valid) validCount += 1;
      await page.mouse.click(pt.x, pt.y, { button: 'left' });
      await sleep(220);
    }
    s = await snap();
    check('showcase stone walls placed around the gatehouse', t === 'wall' && validCount === wallCells.length && wallCells.every(([gx, gz]) => s.buildings.some((b) => b.type === 'wall' && b.gx === gx && b.gz === gz)), `valid ghosts=${validCount}/${wallCells.length}`);
    await page.keyboard.press('Escape');
    await sleep(200);
  }
  s = await snap();
  check('showcase has all 21 building types', SHOWCASE_TYPES.length === 21 && SHOWCASE_TYPES.every((t) => s.buildings.some((b) => b.type === t)), 'missing=' + SHOWCASE_TYPES.filter((t) => !s.buildings.some((b) => b.type === t)).join(','));
  const conn = [sheep, cattle, pig, slaughter, meatMkt, comm, vendor, storage, house3, house4, barley, gate2, well2, well3, schoolBld, parkBld].map((b) => { const live = s.buildings.find((x) => x.id === b.id); return { type: b.type, id: b.id, roadOk: live ? live.roadOk : null, waterOk: live ? live.waterOk : null, status: live ? live.status : 'missing' }; });
  check('showcase additions are road/water connected', conn.every((c) => c.roadOk === true && c.waterOk === true), JSON.stringify(conn.filter((c) => !(c.roadOk && c.waterOk))));
  const countsByType = {};
  for (const b of s.buildings) countsByType[b.type] = (countsByType[b.type] || 0) + 1;
  report.showcase = { buildingCount: s.buildings.length, countsByType, coins: s.coins, pop: s.pop, jobs: s.jobs, goals: s.goals.map((g) => g.id + ':' + g.done) };
  console.log('INFO  showcase town: ' + JSON.stringify(report.showcase));
  check('objectives panel shows All done once school and park stand', (await ev(() => document.getElementById('objectives-count').textContent)) === 'All done! 🎉', await ev(() => document.getElementById('objectives-count').textContent));

  // click-to-connect: a house built off-road has no connector; painting a road up to it links it
  await earned(95, 'connector test house');
  await panCamera(8.5, 6.0);
  await page.keyboard.press('Escape');
  await sleep(160);
  const linkHouse = await place('house', 22, 20);
  await page.keyboard.press('Escape');
  await sleep(200);
  await adv(0.2);
  s = await snap();
  let lh = s.buildings.find((b) => b.id === linkHouse.id);
  const prBefore = await probes();
  check('a house built away from roads starts with no connector link', !!lh && lh.roadLink === null && lh.roadOk === false, `link=${JSON.stringify(lh && lh.roadLink)} roadOk=${lh && lh.roadOk}`);
  await placeRoadCells([[24, 20]]);
  await page.keyboard.press('Escape');
  await sleep(200);
  await adv(0.2);
  s = await snap();
  lh = s.buildings.find((b) => b.id === linkHouse.id);
  const prAfter = await probes();
  check('painting a road up to an existing house connects it with a connector path', !!lh && lh.roadLink !== null && lh.roadLink.x === 24 && lh.roadLink.z === 20 && lh.roadOk === true && prAfter.connectors.count === prBefore.connectors.count + 1, `link=${JSON.stringify(lh && lh.roadLink)} connectors ${prBefore.connectors.count}->${prAfter.connectors.count}`);
  await page.locator('#camera-controls [data-cam="home"]').click();
  await sleep(1500);

  await earned(45, 'yard for house 2');
  let yardOk = await addYard(house2, 'pig_stall', [1.0, 1.6, 0.6, 2.0]);
  await page.keyboard.press('Escape');
  await sleep(180);
  await earned(30, 'yard for house 3');
  yardOk = (await addYard(house3.id, 'garden', [1.0, 1.5, 0.6, 2.0, 0.4])) && yardOk;
  await page.keyboard.press('Escape');
  await sleep(180);
  await earned(40, 'yard for house 4');
  yardOk = (await addYard(house4.id, 'coop', [1.0, 1.5, 0.6, 2.0])) && yardOk;
  await page.keyboard.press('Escape');
  await sleep(180);
  s = await snap();
  const yardState = (id) => s.buildings.find((b) => b.id === id)?.addon;
  check('showcase houses show all three yard types (coop, garden, pig stall)', yardOk && yardState(house1) === 'coop' && yardState(house2) === 'pig_stall' && yardState(house3.id) === 'garden' && yardState(house4.id) === 'coop', `h1=${yardState(house1)} h2=${yardState(house2)} h3=${yardState(house3.id)} h4=${yardState(house4.id)}`);

  // resume at 1x and capture the full town
  await page.locator('.speed-btn[data-speed="1"]').click();
  await sleep(600);
  s = await snap();
  check('game resumes at 1x for the showcase', s.paused === false && s.speed === 1, `paused=${s.paused} speed=${s.speed}`);
  await page.locator('#camera-controls [data-cam="home"]').click();
  await sleep(1500);
  await shot('desktop-10-showcase.png', 500);
  for (let i = 0; i < 3; i++) {
    await page.locator('#camera-controls [data-cam="rotl"]').click();
    await sleep(150);
  }
  await sleep(1600);
  await shot('desktop-11-showcase-rotated.png', 500);
  await page.locator('#camera-controls [data-cam="home"]').click();
  await sleep(1300);

  // close-up of the auto-shaped junctions (T, corner and open 4-way cross) inside the finished town
  await ev(() => {
    const c = window.__ember.cam;
    c.tx = -5.4; c.tz = 0.9; c.dist = 12.5; c.pitch = 0.82; c.yaw = 0.68;
  });
  await sleep(1400);
  await shot('desktop-15-junction.png', 400);
  await page.locator('#camera-controls [data-cam="home"]').click();
  await sleep(1300);

  // ============================================================ 11. animation probe matrix (every building type)
  s = await snap();
  const idByType = {};
  for (const b of s.buildings) if (!idByType[b.type]) idByType[b.type] = b.id;
  const expectVary = {
    wall: ['flameY'],
    gatehouse: ['portcullisY'],
    town_hall: ['bellAngle', 'handAngle', 'flagVertZ'],
    well: ['bucketY'],
    wheat_field: ['growth', 'rowTilt', 'rowScaleY', 'scareAngle'],
    barley_field: ['growth', 'rowTilt', 'rowScaleY', 'scareAngle'],
    mill: ['rotorAngle'],
    bakery: ['pinX', 'ovenGlow', 'bakerArm', 'flagZ'],
    storage: ['hoistY', 'flagZ'],
    sheep_farm: ['sheepX', 'vaneAngle', 'troughWaterY'],
    cattle_farm: ['cowX', 'vaneAngle', 'waterY'],
    pig_farm: ['pigX', 'pinwheelAngle'],
    slaughterhouse: ['cleaverAngle', 'cutAngle'],
    general_store: ['flagZ', 'signAngle', 'goodsY', 'merchantArm', 'shopperX'],
    meat_market: ['flagZ', 'cutAngle', 'flameY', 'vendorArm', 'shopperX'],
    street_vendor: ['goodsY', 'vendorArm', 'cartY', 'buntingAngle'],
    community_market: ['flagZ', 'buntingAngle', 'vendorArm', 'goodsY', 'shopperX'],
    house: ['chickenX', 'smokeVisible'],
    school: ['bellAngle', 'flagZ', 'signAngle', 'windowGlow', 'pupilX', 'pupilY'],
    park: ['duckX', 'duckZ', 'pondRipple', 'buntingAngle', 'lampGlow', 'treeSway'],
  };
  const samples = {};
  const take = async () => {
    const pr = await probes();
    for (const [type, keys] of Object.entries(expectVary)) {
      const id = idByType[type];
      if (!id || !pr.views[id]) continue;
      if (!samples[type]) samples[type] = {};
      for (const k of keys) {
        if (!samples[type][k]) samples[type][k] = [];
        samples[type][k].push(pr.views[id][k]);
      }
    }
    return pr;
  };
  await take();
  await adv(0.75);
  await take();
  await adv(1.05);
  await take();
  await adv(0.85);
  const prEnd = await take();
  const animSummary = {};
  const animFails = [];
  for (const [type, keys] of Object.entries(expectVary)) {
    animSummary[type] = {};
    for (const k of keys) {
      const vals = (samples[type] && samples[type][k]) || [];
      let ok = false;
      let info = '';
      if (k === 'smokeVisible') {
        ok = vals.some((v) => v === true);
        info = vals.join(',');
      } else {
        const nums = vals.filter((v) => typeof v === 'number');
        ok = varies(nums) && (k === 'ovenGlow' ? Math.max(...nums) > 1.2 : true);
        info = nums.length ? `${round(Math.min(...nums))}..${round(Math.max(...nums))}` : 'no numeric samples';
      }
      animSummary[type][k] = { ok, info };
      if (!ok) animFails.push(type + '.' + k + '(' + info + ')');
    }
  }
  report.animation = animSummary;
  check('animation probes change for every animated building type', animFails.length === 0, animFails.length ? 'failing: ' + animFails.join(', ') : `${Object.keys(animSummary).length} types x ${Object.values(animSummary).reduce((n, ks) => n + Object.keys(ks).length, 0)} probes`);
  const millEnd = prEnd.views[idByType.mill];
  check('mill rotor keeps spinning while active', !!millEnd && typeof millEnd.rotorSpeed === 'number' && millEnd.rotorSpeed > 1.8, 'rotorSpeed=' + round(millEnd ? millEnd.rotorSpeed : NaN));
  check('house with coop shows smoke and active chicken', prEnd.views[house1].smokeVisible === true && typeof prEnd.views[house1].chickenX === 'number', JSON.stringify({ smoke: prEnd.views[house1].smokeVisible }));
  await adv(8);
  const prSmoke = await probes();
  const smokeChecks = [['bakery', idByType.bakery], ['slaughterhouse', idByType.slaughterhouse], ['meat_market', idByType.meat_market]].map(([type, id]) => ({ type, visible: prSmoke.views[id] ? prSmoke.views[id].smokeVisible : undefined }));
  check('chimney / brazier smoke is active for bakery, slaughterhouse and meat market', smokeChecks.every((c) => c.visible === true), JSON.stringify(smokeChecks));
  check('traffic walkers are visible in the showcase town', prSmoke.traffic.visible >= 4, JSON.stringify(prSmoke.traffic));

  // ============================================================ 12. villagers, school, park and close-up screenshots
  {
    s = await snap();
    const schoolLive = s.buildings.find((b) => b.type === 'school');
    const parkLive = s.buildings.find((b) => b.type === 'park');
    if (!schoolLive || !parkLive) {
      check('showcase has both a school and a park for villagers', false, 'missing ' + (!schoolLive ? 'school ' : '') + (!parkLive ? 'park' : ''));
    } else {
    const kids = s.villagers.filter((v) => v.age === 'child');
    const adults = s.villagers.filter((v) => v.age === 'adult');
    const working = adults.filter((v) => !!v.placeId);
    const enrolled = kids.filter((v) => v.placeId === schoolLive.id).length;
    check('villagers: adults hold jobs and children fill the school seats', adults.length >= 4 && working.length >= 1 && kids.length >= 1 && enrolled === schoolLive.pupils && enrolled === Math.min(6, kids.length), `adults=${adults.length} working=${working.length} children=${kids.length} enrolled=${enrolled} pupils=${schoolLive.pupils}`);
    check('school teaches pupils (max 6 seats) and park lists 2 benches (4 seats) around the pond', schoolLive.pupils >= 1 && schoolLive.pupils <= 6 && s.pupils === schoolLive.pupils && schoolLive.status.includes('Teaching') && parkLive.status.includes('2 benches (4 seats)'), `pupils=${schoolLive.pupils} status="${schoolLive.status}" park="${parkLive.status}"`);
    const parkProbe = prSmoke.views[parkLive.id];
    const schoolProbe = prSmoke.views[schoolLive.id];
    check('park model has 2 benches x 2 seats (4 seats) and a duck pond', parkProbe.benchCount === 2 && parkProbe.seatCount === 4 && typeof parkProbe.duckX === 'number' && typeof parkProbe.pondRipple === 'number', JSON.stringify(parkProbe));
    check('school model probes are present (bell, pupils, flag)', !!schoolProbe && typeof schoolProbe.bellAngle === 'number' && typeof schoolProbe.pupilX === 'number', JSON.stringify(schoolProbe));
    check('dirt connector paths are drawn for road-side buildings', prSmoke.connectors.count >= 15, 'connectors=' + prSmoke.connectors.count);
    const linked = s.buildings.filter((b) => b.type !== 'road' && b.roadLink);
    check('every road-linked building has a matching connector path', linked.length === prSmoke.connectors.count && linked.every((b) => s.buildings.some((r) => r.type === 'road' && r.gx === b.roadLink.x && r.gz === b.roadLink.z)), `linked=${linked.length} connectors=${prSmoke.connectors.count}`);

    // focus the camera on the park to watch villagers walk there, sit and play
    await ev((id) => {
      const b = window.__ember.engine.getBuilding(id);
      const c = window.__ember.cam;
      c.tx = b.gx + b.w / 2 - 14; c.tz = b.gz + b.d / 2 - 14; c.dist = 14.5; c.pitch = 0.78; c.yaw = 0.68;
    }, parkLive.id);
    await sleep(1300);

    const peak = { walking: 0, seated: 0, playing: 0, inside: 0, atPark: 0, atSchool: 0, atWork: 0, atHome: 0, seatsTaken: 0, visible: 0 };
    const seenVis = new Set();
    let movedSteps = 0;
    let prevSample = null;
    let parkShot = false;
    let schoolShot = false;
    for (let i = 0; i < 26; i++) {
      await adv(3.1);
      const pr = await probes();
      const l = pr.life;
      for (const k of Object.keys(peak)) peak[k] = Math.max(peak[k], l[k]);
      if (l.sampleId) seenVis.add(l.sampleId);
      if (prevSample && prevSample.id === l.sampleId && Math.abs(l.sampleX - prevSample.x) + Math.abs(l.sampleZ - prevSample.z) > 0.03) movedSteps++;
      prevSample = { id: l.sampleId, x: l.sampleX, z: l.sampleZ };
      if (!parkShot && l.seated >= 1 && l.atPark >= 2) {
        parkShot = true;
        await shot('desktop-13-park-villagers.png', 350);
      }
      if (!schoolShot && i === 9) {
        schoolShot = true;
        await ev((id) => {
          const b = window.__ember.engine.getBuilding(id);
          const c = window.__ember.cam;
          c.tx = b.gx + b.w / 2 - 14; c.tz = b.gz + b.d / 2 - 14; c.dist = 13; c.pitch = 0.8; c.yaw = 0.95;
        }, schoolLive.id);
        await sleep(1100);
        await shot('desktop-14-school.png', 350);
        await ev((id) => {
          const b = window.__ember.engine.getBuilding(id);
          const c = window.__ember.cam;
          c.tx = b.gx + b.w / 2 - 14; c.tz = b.gz + b.d / 2 - 14; c.dist = 14.5; c.pitch = 0.78; c.yaw = 0.68;
        }, parkLive.id);
        await sleep(900);
      }
    }
    report.life = { ...peak, movedSteps, distinctVisible: seenVis.size };
    console.log('INFO  villager life: ' + JSON.stringify(report.life));
    check('villagers walk the connector paths and roads', peak.walking >= 1 && movedSteps >= 2 && seenVis.size >= 1, `walking=${peak.walking} moved=${movedSteps} distinct=${seenVis.size}`);
    check('adults go to work', peak.atWork >= 1 && peak.inside >= 1, `atWork=${peak.atWork} inside=${peak.inside} atHome=${peak.atHome}`);
    check('children attend school', peak.atSchool >= 1, `atSchool=${peak.atSchool}`);
    check('villagers sit on the park benches and gather around the pond', peak.atPark >= 1 && peak.seated >= 1 && peak.seatsTaken >= 1 && peak.seatsTaken <= 4, `atPark=${peak.atPark} seated=${peak.seated} seatsTaken=${peak.seatsTaken}`);
    if (!parkShot) await shot('desktop-13-park-villagers.png', 300);
    }
    await page.locator('#camera-controls [data-cam="home"]').click();
    await sleep(1300);
  }

  // final desktop screenshots: inspector on the busiest market + top bar state
  const selComm = await selectByClick(idByType.community_market, [1.2, 1.8, 0.6, 2.0]);
  if (selComm) {
    await sleep(300);
    await shot('desktop-12-market-inspector.png', 250);
    await page.keyboard.press('Escape');
    await sleep(200);
  } else {
    check('community market selectable for inspector screenshot', false, 'click did not select community market');
  }

  // ============================================================ 13. Phase 1: zones, resource nodes, camps, manor, paved roads and land parcels
  {
    await earned(480, 'Phase 1 surveys and camps');
    // pause so every paint and advance below is deterministic
    await page.locator('.speed-btn[data-speed="0"]').click();
    await sleep(260);
    await page.keyboard.press('Escape');
    await sleep(200);

    const panToCell = async (gx, gz, view = { dist: 19, pitch: 0.84, yaw: 0.68 }) => {
      await ev(([x, z, v]) => {
        const c = window.__ember.cam;
        c.tx = x + 0.5 - 14; c.tz = z + 0.5 - 14;
        if (v) { c.dist = v.dist; c.pitch = v.pitch; c.yaw = v.yaw; }
        // snap the eased camera to its target so slow SwiftShader frames cannot leave it drifting while we click
        if (typeof c.settle === 'function') c.settle();
      }, [gx, gz, view]);
      await sleep(520);
      return ev(([x, z]) => {
        const pt = window.__ember.screenOfCell(x, z, 0.08);
        const el = document.elementFromPoint(pt.x, pt.y);
        return { x: Math.round(pt.x), y: Math.round(pt.y), cover: el ? (el.id || el.className || el.tagName) : 'none' };
      }, [gx, gz]);
    };
    const clickCell = async (gx, gz, wait = 240) => {
      const pt = await ev(([x, z]) => window.__ember.screenOfCell(x, z, 0.08), [gx, gz]);
      await page.mouse.move(pt.x, pt.y);
      await sleep(240);
      await page.mouse.click(pt.x, pt.y, { button: 'left' });
      await sleep(wait);
      return pt;
    };

    // --- 13a. resource nodes and unsurveyed parcels exist from the start and are rendered by the world
    const p1Start = await probes();
    const s1Start = await snap();
    const nodeSim = {};
    for (const n of s1Start.nodes) nodeSim[n.type] = (nodeSim[n.type] || 0) + 1;
    check('resource node models match the simulation nodes (forest, stone, berries and fish)', s1Start.nodes.length >= 15 && p1Start.nodes.count === s1Start.nodes.length && p1Start.nodes.visuals === s1Start.nodes.length && Object.keys(nodeSim).every((t) => p1Start.nodes.types[t] === nodeSim[t]), JSON.stringify({ nodes: s1Start.nodes.length, sim: nodeSim, probe: p1Start.nodes.types }));
    check('map starts with four unsurveyed parcels and four locked rim bands', ['north', 'east', 'south', 'west'].every((k) => s1Start.parcels[k] === false) && p1Start.territory.lockedBands === 4 && ['north', 'east', 'south', 'west'].every((k) => p1Start.territory.parcels[k] === false), JSON.stringify({ parcels: s1Start.parcels, territory: p1Start.territory }));

    // --- 13b. Zones tab, Residential brush ghost, painting with real clicks and the automatic house
    await page.locator("#dock-tabs [data-cat='zones']").click();
    await sleep(240);
    const zoneDock = await ev(() => ({
      active: document.querySelector('#dock-tabs .dock-tab.is-active')?.dataset.cat,
      cards: Array.from(document.querySelectorAll('#dock-cards .build-card')).map((c) => c.dataset.type),
      zoneCards: document.querySelectorAll('#dock-cards .card-zone:not(.card-zone-clear)').length,
      colored: Array.from(document.querySelectorAll('#dock-cards .card-zone:not(.card-zone-clear)')).every((c) => (c.style.getPropertyValue('--zone-color') || '').trim().length > 0),
    }));
    check('Zones tab lists 6 coloured zone brushes, Clear Zone and Demolish', zoneDock.active === 'zones' && zoneDock.zoneCards === 6 && zoneDock.colored && zoneDock.cards.join(',') === 'zone_residential,zone_woodcutting,zone_reforestation,zone_foraging,zone_fishing,zone_patrol,zone_none,demolish', JSON.stringify(zoneDock));

    await page.locator("#dock-cards [data-type='zone_residential']").click();
    await sleep(240);
    const brush = await ev(() => ({ tool: window.__ember.tool(), hintHidden: document.getElementById('tool-hint').hidden, hint: document.getElementById('tool-hint').textContent }));
    check('picking the Residential brush arms the zone tool and explains it in the hint bar', brush.tool === 'zone_residential' && brush.hintHidden === false && /Residential zone/i.test(brush.hint) && /rise automatically/i.test(brush.hint), JSON.stringify(brush));

    const resSpot = await ev(() => {
      const em = window.__ember.engine;
      const s = window.__ember.snapshot();
      const occ = new Set();
      for (const b of s.buildings) for (let x = b.gx; x < b.gx + b.w; x++) for (let z = b.gz; z < b.gz + b.d; z++) occ.add(x + ',' + z);
      const roads = new Set(s.buildings.filter((b) => b.type === 'road' || b.type === 'paved_road').map((b) => b.gx + ',' + b.gz));
      const nodes = new Set(s.nodes.map((n) => n.gx + ',' + n.gz));
      const wells = s.buildings.filter((b) => b.type === 'well').map((w) => ({ x: w.gx + w.w / 2 - 14, z: w.gz + w.d / 2 - 14 }));
      for (let gz = 1; gz < 26; gz++) for (let gx = 1; gx < 26; gx++) {
        let ok = true;
        for (let x = gx; x <= gx + 1 && ok; x++) for (let z = gz; z <= gz + 1 && ok; z++) {
          if (occ.has(x + ',' + z) || nodes.has(x + ',' + z) || !em.inTerritory(x, z)) ok = false;
        }
        if (!ok) continue;
        const adj = [[gx - 1, gz], [gx - 1, gz + 1], [gx + 2, gz], [gx + 2, gz + 1], [gx, gz - 1], [gx + 1, gz - 1], [gx, gz + 2], [gx + 1, gz + 2]].some(([x, z]) => roads.has(x + ',' + z));
        if (!adj) continue;
        const cx = gx + 1 - 14, cz = gz + 1 - 14;
        if (!wells.some((w) => Math.hypot(cx - w.x, cz - w.z) <= 6 - 1e-6)) continue;
        return { gx, gz };
      }
      return null;
    });
    let autoHouse = null;
    if (!resSpot) {
      check('free residential site found beside a road within a well reach', false, 'no free 2x2 block next to a road and within 6 tiles of a well');
    } else {
      const resCells = [[resSpot.gx, resSpot.gz], [resSpot.gx + 1, resSpot.gz], [resSpot.gx, resSpot.gz + 1], [resSpot.gx + 1, resSpot.gz + 1]];
      const panRes = await panToCell(resSpot.gx, resSpot.gz);
      for (const [x, z] of resCells) await clickCell(x, z, 190);
      const sZone = await snap();
      const pZone = await probes();
      const painted = resCells.every(([x, z]) => sZone.zones.some((c) => c.x === x && c.z === z && c.zone === 'residential'));
      check('clicking four cells with the Residential brush paints a 2x2 residential zone', painted && sZone.zoneCounts.residential === 4 && pZone.zones.cells === 4 && pZone.zones.rendered === 4, JSON.stringify({ counts: sZone.zoneCounts, probe: pZone.zones, pan: panRes }));

      const hoverCell = await ev(([gx, gz]) => {
        const e = window.__ember;
        for (const [x, z] of [[gx - 1, gz], [gx, gz - 1], [gx + 2, gz + 1], [gx + 1, gz - 1], [gx - 1, gz + 1], [gx + 2, gz]]) {
          if (e.engine.inTerritory(x, z) && !e.engine.getBuildingAt(x, z) && !e.engine.zoneAt(x, z)) return { gx: x, gz: z };
        }
        return { gx: gx - 1, gz };
      }, [resSpot.gx, resSpot.gz]);
      const hoverPt = await ev(([x, z]) => window.__ember.screenOfCell(x, z, 0.08), [hoverCell.gx, hoverCell.gz]);
      await page.mouse.move(hoverPt.x, hoverPt.y);
      await sleep(380);
      const zGhost = await ev(() => ({ ghost: window.__ember.ghost(), probe: window.__ember.probes().ghost }));
      check('the zone brush shows a valid ghost quad on a free cell while hovering the map', zGhost.ghost?.tool === 'zone_residential' && zGhost.ghost?.shown === true && zGhost.ghost?.valid === true && zGhost.ghost?.gx === hoverCell.gx && zGhost.ghost?.gz === hoverCell.gz && zGhost.probe.tool === 'zone_residential' && zGhost.probe.visible === true, JSON.stringify({ hoverCell, ...zGhost }));
      await shot('desktop-16-zone-brush.png', 250);

      autoHouse = await ev(([gx, gz]) => {
        const e = window.__ember;
        const em = e.engine;
        const before = em.getSnapshot();
        let prev = before.coins;
        let raisedAt = -1;
        let drop = 0;
        let houseId = null;
        for (let i = 0; i < 80; i++) {
          e.advance(0.05);
          const sn = em.getSnapshot();
          const h = sn.buildings.find((b) => b.type === 'house' && b.gx === gx && b.gz === gz && b.zoned);
          if (h) { raisedAt = Math.round((i + 1) * 0.05 * 100) / 100; drop = prev - sn.coins; houseId = h.id; break; }
          prev = sn.coins;
        }
        e.advance(12);
        const after = em.getSnapshot();
        const h = houseId ? after.buildings.find((b) => b.id === houseId) : null;
        e.refresh();
        return { before: before.coins, raisedAt, drop, houseId, residents: h ? h.residents : -1, zoned: h ? h.zoned : false, roadOk: h ? h.roadOk : false, waterOk: h ? h.waterOk : false, status: h ? h.status : '' };
      }, [resSpot.gx, resSpot.gz]);
      check('a residential zone raises a house automatically on the next 2.5s tick and charges 80 coins', !!autoHouse.houseId && autoHouse.zoned === true && autoHouse.raisedAt >= 2.45 && autoHouse.raisedAt <= 2.8 && autoHouse.drop === 80 && autoHouse.roadOk === true && autoHouse.waterOk === true && autoHouse.residents >= 1, JSON.stringify(autoHouse));
      await shot('desktop-17-auto-house.png', 350);

      // Clear Zone: allowed even under the auto-raised house, and the house itself stays
      await page.locator("#dock-cards [data-type='zone_none']").click();
      await sleep(240);
      const clearBrush = await ev(() => ({ tool: window.__ember.tool(), hint: document.getElementById('tool-hint').textContent }));
      for (const [x, z] of resCells) await clickCell(x, z, 200);
      const sClear = await snap();
      const pClear = await probes();
      check('Clear Zone removes the painted zone even under the auto-raised house, which stays standing', clearBrush.tool === 'zone_none' && /Clear/i.test(clearBrush.hint) && (sClear.zoneCounts.residential || 0) === 0 && pClear.zones.cells === 0 && pClear.zones.rendered === 0 && sClear.buildings.some((b) => b.id === autoHouse.houseId), JSON.stringify({ counts: sClear.zoneCounts, probe: pClear.zones, tool: clearBrush.tool }));
      await page.keyboard.press('Escape');
      await sleep(180);
    }

    // --- 13c. Paved Road: shares the junction auto-shape network with dirt roads
    await page.locator("#dock-tabs [data-cat='roads']").click();
    await sleep(220);
    const roadDock = await ev(() => Array.from(document.querySelectorAll('#dock-cards .build-card')).map((c) => c.dataset.type));
    check('Roads and Walls tab offers Paved Road alongside the dirt Road', roadDock.includes('paved_road') && roadDock.includes('road') && roadDock.includes('demolish'), roadDock.join(','));

    const roadSpot = await ev(() => {
      const s = window.__ember.snapshot();
      const occ = new Set();
      for (const b of s.buildings) for (let x = b.gx; x < b.gx + b.w; x++) for (let z = b.gz; z < b.gz + b.d; z++) occ.add(x + ',' + z);
      const nodeSet = new Set(s.nodes.map((n) => n.gx + ',' + n.gz));
      const dirt = s.buildings.filter((b) => b.type === 'road');
      const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
      for (const pass of [0, 1]) {
        for (const r of dirt) {
          const arms = dirs.map(([dx, dz]) => [r.gx + dx, r.gz + dz]);
          const armCount = arms.filter(([x, z]) => occ.has(x + ',' + z)).length;
          if (pass === 0 && armCount !== 1) continue;
          for (const [x, z] of arms) {
            if (x < 1 || z < 1 || x > 26 || z > 26) continue;
            if (occ.has(x + ',' + z) || nodeSet.has(x + ',' + z)) continue;
            return { dirt: { gx: r.gx, gz: r.gz, id: r.id }, at: { gx: x, gz: z } };
          }
        }
      }
      return null;
    });
    if (!roadSpot) {
      check('free cell beside a dirt road found for the Paved Road test', false, 'no dirt road has a free neighbour');
    } else {
      const pavedTool = await pickTool('paved_road');
      const panPaved = await panToCell(roadSpot.at.gx, roadSpot.at.gz, { dist: 14, pitch: 0.82, yaw: 0.68 });
      await page.mouse.move(panPaved.x, panPaved.y);
      await sleep(420);
      const beforePaved = await snap();
      const prBeforePaved = await probes();
      const oldDirtProbe = roadProbeAnyOf(prBeforePaved, beforePaved, roadSpot.dirt.gx, roadSpot.dirt.gz);
      const wantPavedMask = roadMaskAnyFromSnap(beforePaved, roadSpot.at.gx, roadSpot.at.gz);
      const wantPavedKind = roadKindOfMask(wantPavedMask);
      const pavedGhost = await ev(() => ({ ghost: window.__ember.ghost(), shape: window.__ember.probes().ghost }));
      check('Paved Road ghost previews the junction it will form against the touching dirt roads', pavedTool === 'paved_road' && pavedGhost.ghost?.tool === 'paved_road' && pavedGhost.ghost?.gx === roadSpot.at.gx && pavedGhost.ghost?.gz === roadSpot.at.gz && pavedGhost.ghost?.valid === true && pavedGhost.shape.visible === true && pavedGhost.shape.roadMask === wantPavedMask && pavedGhost.shape.roadKind === wantPavedKind, JSON.stringify({ want: wantPavedKind + ':' + wantPavedMask, at: roadSpot.at, ghost: pavedGhost.ghost, shape: pavedGhost.shape, pan: panPaved }));
      await page.mouse.click(panPaved.x, panPaved.y, { button: 'left' });
      await sleep(360);
      const sPaved = await snap();
      const prPaved = await probes();
      const pavedB = sPaved.buildings.find((b) => b.type === 'paved_road' && b.gx === roadSpot.at.gx && b.gz === roadSpot.at.gz);
      const pavedProbe = pavedB ? roadProbeAnyOf(prPaved, sPaved, roadSpot.at.gx, roadSpot.at.gz) : null;
      const dirtProbe = roadProbeAnyOf(prPaved, sPaved, roadSpot.dirt.gx, roadSpot.dirt.gz);
      const dirtWantMask = roadMaskAnyFromSnap(sPaved, roadSpot.dirt.gx, roadSpot.dirt.gz);
      const dirtStill = sPaved.buildings.find((b) => b.id === roadSpot.dirt.id);
      check('clicking with Paved Road builds it for 9 coins and reshapes the touching dirt road into a shared junction', !!pavedB && sPaved.coins === beforePaved.coins - 9 && !!pavedProbe && pavedProbe.type === 'paved_road' && pavedProbe.mask === wantPavedMask && pavedProbe.kind === wantPavedKind && !!dirtProbe && !!oldDirtProbe && !!dirtStill && dirtProbe.mask === dirtWantMask && dirtProbe.kind === roadKindOfMask(dirtWantMask) && dirtProbe.mask !== oldDirtProbe.mask, JSON.stringify({ paved: pavedProbe, dirt: { old: oldDirtProbe, now: dirtProbe, want: roadKindOfMask(dirtWantMask) + ':' + dirtWantMask }, coins: [beforePaved.coins, sPaved.coins] }));
      await page.mouse.move(720, 20);
      await sleep(380);
      await shot('desktop-18-paved-road.png', 250);
      await page.keyboard.press('Escape');
      await sleep(180);
    }

    // --- 13d. Extraction tab + camps bound to their resource nodes (lumber + hunting)
    await page.locator("#dock-tabs [data-cat='extraction']").click();
    await sleep(220);
    const extDock = await ev(() => Array.from(document.querySelectorAll('#dock-cards .build-card')).map((c) => ({ type: c.dataset.type, name: c.querySelector('.card-name')?.textContent ?? '' })));
    check('Extraction tab lists Lumber, Stonecutter, Forester, Gathering, Fishing and Hunting Camps + Demolish', extDock.map((c) => c.type).join(',') === 'lumber_camp,stonecutter_camp,forester_camp,gathering_hut,fishing_hut,hunting_camp,demolish', JSON.stringify(extDock));

    // plan a 2×2 camp footprint that covers a matching node (drawn in the camp's front-right corner), preferring an isolated node
    const campPlanFor = async (nodeType) => ev((want) => {
      const s = window.__ember.snapshot();
      const occ = new Set();
      for (const b of s.buildings) for (let x = b.gx; x < b.gx + b.w; x++) for (let z = b.gz; z < b.gz + b.d; z++) occ.add(x + ',' + z);
      const nodeAt = new Map(s.nodes.map((n) => [n.gx + ',' + n.gz, n]));
      const clear = (x, z) => x >= 1 && z >= 1 && x < 27 && z < 27 && !occ.has(x + ',' + z);
      const free = (x, z) => clear(x, z) && !nodeAt.has(x + ',' + z);
      let best = null;
      for (const n of s.nodes.filter((o) => o.type === want && o.amount > 0)) {
        for (const [ox, oz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const gx = n.gx - ox, gz = n.gz - oz;
          if (gx < 1 || gz < 1 || gx > 25 || gz > 25) continue;
          const cells = [[gx, gz], [gx + 1, gz], [gx, gz + 1], [gx + 1, gz + 1]];
          if (!cells.every(([x, z]) => clear(x, z))) continue;
          if (cells.some(([x, z]) => { const o = nodeAt.get(x + ',' + z); return o && o.id !== n.id; })) continue;
          const roadCands = [[gx - 1, gz], [gx - 1, gz + 1], [gx + 2, gz], [gx + 2, gz + 1], [gx, gz - 1], [gx + 1, gz - 1], [gx, gz + 2], [gx + 1, gz + 2]].filter(([x, z]) => free(x, z));
          if (!roadCands.length) continue;
          const cx = gx + 1 - 14, cz = gz + 1 - 14;
          const otherNear = s.nodes.some((o) => o.id !== n.id && o.type === want && Math.hypot(o.gx + 0.5 - 14 - cx, o.gz + 0.5 - 14 - cz) <= 6.9);
          const plan = { node: { id: n.id, gx: n.gx, gz: n.gz, amount: n.amount, variant: n.variant ?? 0 }, block: { gx, gz }, road: { gx: roadCands[0][0], gz: roadCands[0][1] }, isolated: !otherNear };
          if (plan.isolated) return plan;
          if (!best) best = plan;
        }
      }
      return best;
    }, nodeType);

    async function buildRoadAndCamp(campType, plan) {
      await panToCell(plan.road.gx, plan.road.gz, { dist: 16, pitch: 0.84, yaw: 0.68 });
      const rTool = await pickTool('road');
      await clickCell(plan.road.gx, plan.road.gz, 300);
      const sRoad = await snap();
      const roadOkBuilt = rTool === 'road' && sRoad.buildings.some((b) => b.type === 'road' && b.gx === plan.road.gx && b.gz === plan.road.gz);
      const built = roadOkBuilt ? await place(campType, plan.block.gx, plan.block.gz) : null;
      return { roadOkBuilt, built };
    }

    const lumberPlan = await campPlanFor('forest');
    let lumberRun = null;
    if (!lumberPlan) {
      check('free camp site covering a forest node found', false, 'no free 2x2 block covers a forest node');
    } else {
      const bareSpot = await ev(() => {
        const em = window.__ember.engine;
        const s = window.__ember.snapshot();
        const occ = new Set();
        for (const b of s.buildings) for (let x = b.gx; x < b.gx + b.w; x++) for (let z = b.gz; z < b.gz + b.d; z++) occ.add(x + ',' + z);
        const nodes = new Set(s.nodes.map((n) => n.gx + ',' + n.gz));
        for (let gz = 2; gz < 26; gz++) for (let gx = 2; gx < 26; gx++) {
          const cells = [[gx, gz], [gx + 1, gz], [gx, gz + 1], [gx + 1, gz + 1]];
          if (cells.some(([x, z]) => occ.has(x + ',' + z) || nodes.has(x + ',' + z))) continue;
          const c = em.canPlace('lumber_camp', gx, gz, 0);
          if (!c.ok && /Must be placed on forest/.test(c.reason || '')) return { gx, gz, reason: c.reason };
        }
        return null;
      });
      let bareGhost = null;
      if (bareSpot) {
        await pickTool('lumber_camp');
        await panToCell(bareSpot.gx, bareSpot.gz, { dist: 16, pitch: 0.84, yaw: 0.68 });
        await moveToFootprint(bareSpot.gx, bareSpot.gz, 2, 2);
        await sleep(220);
        bareGhost = await ghost();
        await page.keyboard.press('Escape');
        await sleep(160);
      }
      check('Lumber Camp tool refuses bare ground without a forest node and explains why', !!bareSpot && !!bareGhost && bareGhost.tool === 'lumber_camp' && bareGhost.valid === false && /Must be placed on forest/.test(bareGhost.reason || ''), JSON.stringify({ bareSpot, bareGhost }));

      const lRoad = await buildRoadAndCamp('lumber_camp', lumberPlan);
      lumberRun = await ev(([blockGx, blockGz, nodeId]) => {
        const e = window.__ember;
        const em = e.engine;
        const findCamp = (sn) => sn.buildings.find((b) => b.type === 'lumber_camp' && b.gx === blockGx && b.gz === blockGz);
        const before = em.getSnapshot();
        const woodBefore = before.resources.wood || 0;
        const boundBeforeNode = before.nodes.find((n) => n.id === nodeId);
        const boundBefore = boundBeforeNode ? boundBeforeNode.amount : -1;
        for (let guard = 0; guard < 16; guard++) {
          em.advance(2.5);
          const c = findCamp(em.getSnapshot());
          if (c && c.cycles >= 2) break;
        }
        const after = em.getSnapshot();
        const camp = findCamp(after);
        const boundAfter = after.nodes.find((n) => n.id === nodeId);
        e.refresh();
        const pr = e.probes();
        return {
          seconds: Math.round((after.time - before.time) * 100) / 100,
          camp: camp ? { id: camp.id, nodeId: camp.nodeId, status: camp.status, cycles: camp.cycles, staff: camp.staff, roadOk: camp.roadOk, waterOk: camp.waterOk, totalProduced: camp.totalProduced, active: camp.active } : null,
          woodBefore, woodAfter: after.resources.wood || 0,
          boundBefore, boundAfter: boundAfter ? boundAfter.amount : -1,
          probe: camp ? pr.views[camp.id] : null,
          groundForests: pr.nodes.types.forest || 0,
          snapForests: after.nodes.filter((n) => n.type === 'forest').length,
        };
      }, [lumberPlan.block.gx, lumberPlan.block.gz, lumberPlan.node.id]);
      check('Lumber Camp is placed from the card covering a forest node, binds it, shows the tree in its corner and adds wood', lRoad.roadOkBuilt && !!lRoad.built && !!lumberRun.camp && lumberRun.camp.roadOk === true && lumberRun.camp.waterOk === true && lumberRun.camp.active === true && lumberRun.camp.nodeId === lumberPlan.node.id && lumberRun.camp.cycles >= 2 && /Felling forest at \(\d+, \d+\)/.test(lumberRun.camp.status) && lumberRun.woodAfter - lumberRun.woodBefore === lumberRun.camp.totalProduced && lumberRun.woodAfter - lumberRun.woodBefore >= 4 && lumberRun.boundBefore - lumberRun.boundAfter === lumberRun.camp.totalProduced && !!lumberRun.probe && lumberRun.probe.resource === 1 && lumberRun.groundForests === lumberRun.snapForests - 1, JSON.stringify({ plan: lumberPlan, built: !!lRoad.built, run: lumberRun }));
      await shot('desktop-19-lumber-camp.png', 350);
      await page.keyboard.press('Escape');
      await sleep(180);

      if (lumberPlan.isolated) {
        const bare = await ev(([blockGx, blockGz, nodeId]) => {
          const e = window.__ember;
          const em = e.engine;
          let guard = 0;
          while (em.nodes.some((n) => n.id === nodeId) && guard++ < 300) em.advance(0.5);
          em.advance(0.3);
          e.refresh();
          const sn = em.getSnapshot();
          const camp = sn.buildings.find((b) => b.type === 'lumber_camp' && b.gx === blockGx && b.gz === blockGz);
          const pr = e.probes();
          return {
            nodeGone: !sn.nodes.some((n) => n.id === nodeId),
            nodeId: camp ? camp.nodeId : 'missing',
            status: camp ? camp.status : '',
            probe: camp ? pr.views[camp.id] : null,
            wood: sn.resources.wood || 0,
          };
        }, [lumberPlan.block.gx, lumberPlan.block.gz, lumberPlan.node.id]);
        check('depleting the bound forest removes the node, strips the corner tree (bare camp) and leaves the camp waiting', bare.nodeGone && bare.nodeId === null && /Waiting for forest within 6 tiles/.test(bare.status) && !!bare.probe && bare.probe.resource === 0 && bare.wood > lumberRun.woodAfter, JSON.stringify(bare));
        await shot('desktop-19b-lumber-camp-bare.png', 350);
      }
    }

    // --- 13d2. Hunting Camp bound to a game pack: pen animals match species, meat produced, pen empties and refills
    const huntPlan = await campPlanFor('game');
    if (!huntPlan) {
      check('free camp site covering a game pack found', false, 'no free 2x2 block covers a game node');
    } else {
      const hRoad = await buildRoadAndCamp('hunting_camp', huntPlan);
      const huntRun = await ev(([blockGx, blockGz, nodeId]) => {
        const e = window.__ember;
        const em = e.engine;
        const findCamp = (sn) => sn.buildings.find((b) => b.type === 'hunting_camp' && b.gx === blockGx && b.gz === blockGz);
        const before = em.getSnapshot();
        const meatBefore = before.resources.meat || 0;
        const boundBeforeNode = before.nodes.find((n) => n.id === nodeId);
        const boundBefore = boundBeforeNode ? boundBeforeNode.amount : -1;
        for (let guard = 0; guard < 12; guard++) {
          em.advance(2.3);
          const c = findCamp(em.getSnapshot());
          if (c && c.cycles >= 1) break;
        }
        const after = em.getSnapshot();
        const camp = findCamp(after);
        const boundAfter = after.nodes.find((n) => n.id === nodeId);
        e.refresh();
        const pr = e.probes();
        return {
          camp: camp ? { id: camp.id, nodeId: camp.nodeId, status: camp.status, cycles: camp.cycles, totalProduced: camp.totalProduced, recipe: camp.recipe, roadOk: camp.roadOk, waterOk: camp.waterOk } : null,
          meatBefore, meatAfter: after.resources.meat || 0,
          boundBefore, boundAfter: boundAfter ? boundAfter.amount : -1,
          probe: camp ? pr.views[camp.id] : null,
          groundGame: pr.nodes.types.game || 0,
          snapGame: after.nodes.filter((n) => n.type === 'game').length,
        };
      }, [huntPlan.block.gx, huntPlan.block.gz, huntPlan.node.id]);
      check('Hunting Camp is placed covering a game pack: the pen holds the pack animals, species matches and meat is produced', hRoad.roadOkBuilt && !!hRoad.built && !!huntRun.camp && huntRun.camp.roadOk === true && huntRun.camp.waterOk === true && huntRun.camp.nodeId === huntPlan.node.id && huntRun.camp.cycles >= 1 && huntRun.camp.recipe === 'meat' && /Hunting game at \(\d+, \d+\)/.test(huntRun.camp.status) && huntRun.camp.totalProduced >= 1 && huntRun.boundBefore - huntRun.boundAfter === huntRun.camp.totalProduced && !!huntRun.probe && huntRun.probe.resource === 1 && huntRun.probe.species === huntPlan.node.variant && huntRun.probe.animals > 0 && huntRun.probe.pen === 1 && huntRun.groundGame === huntRun.snapGame - 1, JSON.stringify({ plan: huntPlan, built: !!hRoad.built, run: huntRun }));
      await shot('desktop-19c-hunting-camp.png', 350);
      await page.keyboard.press('Escape');
      await sleep(160);

      const huntBare = await ev(([blockGx, blockGz, nodeId]) => {
        const e = window.__ember;
        const em = e.engine;
        const findCamp = () => em.buildings.find((b) => b.type === 'hunting_camp' && b.gx === blockGx && b.gz === blockGz);
        let guard = 0;
        while (guard++ < 2000) {
          const n = em.nodes.find((o) => o.id === nodeId);
          if (!n || n.amount <= 0) break;
          em.advance(0.1);
        }
        em.advance(0.15);
        e.refresh();
        const c0 = findCamp();
        const pr0 = e.probes();
        const emptyProbe = c0 ? pr0.views[c0.id] : null;
        const emptyStatus = c0 ? c0.status : '';
        const boundAtZero = em.nodes.some((o) => o.id === nodeId && o.amount === 0);
        guard = 0;
        while (guard++ < 400) {
          const n = em.nodes.find((o) => o.id === nodeId);
          if (n && n.amount > 0) break;
          em.advance(0.1);
        }
        e.refresh();
        const c1 = findCamp();
        const pr1 = e.probes();
        const fullProbe = c1 ? pr1.views[c1.id] : null;
        return { emptyStatus, boundAtZero, emptyProbe, fullProbe, nodeIdAfter: c1 ? c1.nodeId : 'missing', meat: e.snapshot().resources.meat || 0 };
      }, [huntPlan.block.gx, huntPlan.block.gz, huntPlan.node.id]);
      check('hunting the pack empty empties the pen (resource 0, animals 0) while bound, then the pack regrows and the animals return', /Waiting for the game pack to regrow/.test(huntBare.emptyStatus) && huntBare.boundAtZero && !!huntBare.emptyProbe && huntBare.emptyProbe.resource === 0 && huntBare.emptyProbe.animals === 0 && !!huntBare.fullProbe && huntBare.fullProbe.resource === 1 && huntBare.fullProbe.animals > 0 && huntBare.fullProbe.species === huntPlan.node.variant && huntBare.nodeIdAfter === huntPlan.node.id, JSON.stringify(huntBare));
      await shot('desktop-19d-hunting-camp-regrown.png', 350);
    }

    // --- 13e. Manor House monument: influence radius, inspector and growth ring
    const manorPlan = await ev(() => {
      const s = window.__ember.snapshot();
      const occ = new Set();
      for (const b of s.buildings) for (let x = b.gx; x < b.gx + b.w; x++) for (let z = b.gz; z < b.gz + b.d; z++) occ.add(x + ',' + z);
      const nodeSet = new Set(s.nodes.map((n) => n.gx + ',' + n.gz));
      const houses = s.buildings.filter((b) => b.type === 'house').map((h) => ({ id: h.id, x: h.gx + h.w / 2 - 14, z: h.gz + h.d / 2 - 14 }));
      const free = (x, z) => x >= 0 && z >= 0 && x < 28 && z < 28 && !occ.has(x + ',' + z) && !nodeSet.has(x + ',' + z);
      for (let gz = 0; gz < 26; gz++) for (let gx = 0; gx < 26; gx++) {
        let ok = true;
        for (let x = gx; x < gx + 3 && ok; x++) for (let z = gz; z < gz + 3 && ok; z++) if (!free(x, z)) ok = false;
        if (!ok) continue;
        const cx = gx + 1.5 - 14, cz = gz + 1.5 - 14;
        const near = houses.filter((h) => Math.hypot(h.x - cx, h.z - cz) <= 7 - 1e-6).map((h) => h.id);
        if (near.length < 2) continue;
        const roadCands = [];
        for (let z = gz; z < gz + 3; z++) { roadCands.push([gx - 1, z], [gx + 3, z]); }
        for (let x = gx; x < gx + 3; x++) { roadCands.push([x, gz - 1], [x, gz + 3]); }
        const road = roadCands.find(([x, z]) => free(x, z));
        if (!road) continue;
        return { block: { gx, gz }, road: { gx: road[0], gz: road[1] }, near };
      }
      return null;
    });
    if (!manorPlan) {
      check('free 3x3 manor site beside houses found', false, 'no free 3x3 block with a free road cell within 7 tiles of two houses');
    } else {
      await panToCell(manorPlan.road.gx, manorPlan.road.gz, { dist: 21, pitch: 0.86, yaw: 0.68 });
      const mRoadTool = await pickTool('road');
      await clickCell(manorPlan.road.gx, manorPlan.road.gz, 320);
      const sMRoad = await snap();
      const manorBuilt = sMRoad.buildings.some((b) => b.type === 'road' && b.gx === manorPlan.road.gx && b.gz === manorPlan.road.gz) ? await place('manor', manorPlan.block.gx, manorPlan.block.gz) : null;
      await page.keyboard.press('Escape');
      await sleep(220);
      await adv(0.2);
      const sManor = await snap();
      const mB = sManor.buildings.find((b) => b.type === 'manor');
      const mcx = manorPlan.block.gx + 1.5 - 14;
      const mcz = manorPlan.block.gz + 1.5 - 14;
      const nearIds = sManor.buildings.filter((b) => b.type === 'house').filter((h) => Math.hypot(h.gx + h.w / 2 - 14 - mcx, h.gz + h.d / 2 - 14 - mcz) <= 7 + 1e-6).map((h) => h.id).sort();
      check('Manor House is placed from the Town tab, connects to its road and counts the houses inside 7 tiles', mRoadTool === 'road' && !!manorBuilt && !!mB && mB.roadOk === true && sManor.manor.radius === 7 && sManor.manor.houses >= 2 && sManor.manor.houses === nearIds.length && [...sManor.manor.houseIds].sort().join(',') === nearIds.join(',') && /Estate seat — \d+ houses? in influence \(\+25% growth, \+\d+ coins per tax\)/.test(mB.status), JSON.stringify({ plan: manorPlan, status: mB ? mB.status : null, manor: sManor.manor, nearIds }));
      const selManor = await selectByClick(mB ? mB.id : '', [1.4, 2.0, 0.8, 2.6]);
      await sleep(280);
      const inspM = await readInspector();
      const pManor = await probes();
      check('selecting the Manor shows its estate inspector and a 7-tile influence ring', !!selManor && inspM.title === 'Manor House' && inspM.text.includes('Estate seat') && inspM.text.includes('Radius 7 tiles') && pManor.coverageVisible === true && pManor.coverageRadius === 7, JSON.stringify({ selected: !!selManor, title: inspM.title, coverageVisible: pManor.coverageVisible, coverageRadius: pManor.coverageRadius, text: inspM.text.slice(0, 220) }));
      await shot('desktop-20-manor-influence.png', 320);
      await page.keyboard.press('Escape');
      await sleep(200);
    }

    // --- 13f. Land tab: survey North Ridge, then build on the unlocked rim while the locked east rim refuses
    await page.locator('#camera-controls [data-cam="home"]').click();
    await sleep(1400);
    await page.locator("#dock-tabs [data-cat='land']").click();
    await sleep(240);
    const landDock = await ev(() => ({
      active: document.querySelector('#dock-tabs .dock-tab.is-active')?.dataset.cat,
      parcels: Array.from(document.querySelectorAll('#dock-cards .card-parcel')).map((c) => ({ id: c.dataset.parcel, name: c.querySelector('.card-name')?.textContent ?? '', cost: (c.querySelector('.card-cost')?.textContent ?? '').replace(/\s+/g, ' ').trim(), built: c.classList.contains('is-built') })),
    }));
    check('Land tab lists the four surveyable parcels with their prices', landDock.active === 'land' && landDock.parcels.map((p) => p.id).join(',') === 'north,east,south,west' && landDock.parcels.every((p) => /🪙\s*\d+/.test(p.cost) && p.built === false), JSON.stringify(landDock));
    const beforeParcel = await snap();
    const prBeforeParcel = await probes();
    await page.locator("#dock-cards [data-parcel='north']").click();
    await sleep(420);
    const sParcel = await snap();
    const prParcel = await probes();
    const tParcel = await toasts();
    const northCard = await ev(() => { const c = document.querySelector("#dock-cards [data-parcel='north']"); return { built: c.classList.contains('is-built'), cost: (c.querySelector('.card-cost')?.textContent ?? '').replace(/\s+/g, ' ').trim(), disabled: !!c.disabled }; });
    await shot('desktop-21-land-parcels.png', 0);
    check('clicking North Ridge charges 110 coins, unlocks 4 nodes, lifts a locked rim band and marks the card surveyed', sParcel.coins === beforeParcel.coins - 110 && sParcel.parcels.north === true && sParcel.parcels.east === false && sParcel.nodes.length === beforeParcel.nodes.length + 4 && prParcel.nodes.count === sParcel.nodes.filter((n) => !sParcel.buildings.some((b) => b.nodeId === n.id)).length && prParcel.nodes.visuals === prParcel.nodes.count && prParcel.territory.parcels.north === true && prParcel.territory.lockedBands === prBeforeParcel.territory.lockedBands - 1 && northCard.built === true && /Surveyed/.test(northCard.cost) && tParcel.some((t) => /North Ridge surveyed/.test(t.text)), JSON.stringify({ coins: [beforeParcel.coins, sParcel.coins], nodes: [beforeParcel.nodes.length, sParcel.nodes.length], locked: [prBeforeParcel.territory.lockedBands, prParcel.territory.lockedBands], card: northCard, toasts: tParcel.map((t) => t.text) }));
    // a road on the surveyed north rim is allowed; the still-locked east rim refuses with a survey prompt
    const rimRoadTool = await pickTool('road');
    const panLocked = await panToCell(28, 10, { dist: 20, pitch: 0.84, yaw: 0.68 });
    await page.mouse.move(panLocked.x, panLocked.y);
    await sleep(420);
    const lockedGhost = await ev(() => window.__ember.ghost());
    await page.mouse.click(panLocked.x, panLocked.y, { button: 'left' });
    await sleep(300);
    const sLockedClick = await snap();
    const panNorth = await panToCell(12, -1, { dist: 20, pitch: 0.84, yaw: 0.68 });
    await page.mouse.move(panNorth.x, panNorth.y);
    await sleep(420);
    const northGhost = await ev(() => window.__ember.ghost());
    const beforeRim = await snap();
    await page.mouse.click(panNorth.x, panNorth.y, { button: 'left' });
    await sleep(340);
    const sRim = await snap();
    const rimRoad = sRim.buildings.find((b) => b.type === 'road' && b.gx === 12 && b.gz === -1);
    check('the locked east rim refuses with a survey prompt, then the surveyed north rim accepts a road', rimRoadTool === 'road' && !!lockedGhost && lockedGhost.valid === false && /survey that parcel/i.test(lockedGhost.reason || '') && !!northGhost && northGhost.valid === true && !!rimRoad && sRim.coins === beforeRim.coins - 4 && sLockedClick.coins === beforeParcel.coins - 110 && !sLockedClick.buildings.some((b) => b.type === 'road' && b.gx === 28 && b.gz === 10), JSON.stringify({ lockedGhost, northGhost, rimRoad: rimRoad ? { gx: rimRoad.gx, gz: rimRoad.gz } : null, coins: [beforeRim.coins, sRim.coins], lockedCoins: sLockedClick.coins, pans: [panLocked.cover, panNorth.cover] }));
    await page.mouse.move(720, 20);
    await page.waitForFunction(() => document.querySelectorAll('#toasts .toast').length === 0, null, { timeout: 6000 }).catch(() => {});
    await sleep(250);
    await shot('desktop-22-new-land-road.png', 250);
    await page.keyboard.press('Escape');
    await sleep(200);
    await page.locator('#camera-controls [data-cam="home"]').click();
    await sleep(1400);
  }

  // ============================================================ 14. save / Continue round-trip in the browser
  {
    await page.locator('.speed-btn[data-speed="0"]').click();
    await sleep(280);
    await page.keyboard.press('Escape');
    await sleep(200);
    const beforeReload = await ev(() => {
      const ok = window.__ember.saveNow();
      const snap = JSON.parse(JSON.stringify(window.__ember.snapshot()));
      const meta = window.__ember.saveMeta();
      return {
        ok,
        coins: snap.coins,
        buildings: snap.buildings.length,
        nodes: snap.nodes.map((n) => n.id).sort(),
        time: snap.time,
        grid: snap.grid,
        huntId: snap.buildings.find((b) => b.type === 'hunting_camp')?.id || null,
        huntNode: snap.buildings.find((b) => b.type === 'hunting_camp')?.nodeId || null,
        lumberNode: snap.buildings.find((b) => b.type === 'lumber_camp')?.nodeId || null,
        meta,
      };
    });
    await page.reload({ waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => window.__ember && window.__ember.ready === true, null, { timeout: 120000 });
    await page.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 30000 });
    await sleep(700);
    const menuAgain = await ev(() => ({
      startHidden: document.getElementById('start-menu').hidden,
      continueHidden: document.getElementById('btn-continue').hidden,
      continueText: (document.getElementById('btn-continue').textContent || '').replace(/\s+/g, ' ').trim(),
      meta: window.__ember.saveMeta(),
      grid: window.__ember.snapshot().grid,
    }));
    check('after a reload the start menu shows ⏩ Continue with the saved town summary (day, buildings, grid)', beforeReload.ok === true && !menuAgain.startHidden && menuAgain.continueHidden === false && /Continue/.test(menuAgain.continueText) && /Day\s+\d+/.test(menuAgain.continueText) && menuAgain.continueText.includes(beforeReload.meta.buildings + ' buildings') && menuAgain.continueText.includes(beforeReload.grid + '×' + beforeReload.grid) && menuAgain.grid === 28 && !!menuAgain.meta && menuAgain.meta.grid === beforeReload.grid && menuAgain.meta.buildings === beforeReload.meta.buildings, JSON.stringify({ before: beforeReload.meta, menuAgain }));
    await shot('desktop-23-continue-button.png', 250);
    await page.locator('#btn-continue').click();
    await sleep(900);
    const afterContinue = await ev(() => {
      const snap = JSON.parse(JSON.stringify(window.__ember.snapshot()));
      return {
        startHidden: document.getElementById('start-menu').hidden,
        menuOpen: window.__ember.settings().menuOpen,
        coins: snap.coins,
        buildings: snap.buildings.length,
        nodes: snap.nodes.map((n) => n.id).sort(),
        grid: snap.grid,
        huntId: snap.buildings.find((b) => b.type === 'hunting_camp')?.id || null,
        huntNode: snap.buildings.find((b) => b.type === 'hunting_camp')?.nodeId || null,
        lumberNode: snap.buildings.find((b) => b.type === 'lumber_camp')?.nodeId || null,
        time: snap.time,
      };
    });
    const sameNodes = afterContinue.nodes.join('|') === beforeReload.nodes.join('|');
    check('Continue resumes the saved town (grid, node list, buildings, camp bindings, coins) and closes the start menu', afterContinue.startHidden === true && afterContinue.menuOpen === false && afterContinue.grid === beforeReload.grid && sameNodes && afterContinue.buildings >= beforeReload.buildings && Math.abs(afterContinue.coins - beforeReload.coins) < 60 && afterContinue.huntId === beforeReload.huntId && afterContinue.huntNode === beforeReload.huntNode && afterContinue.lumberNode === beforeReload.lumberNode && afterContinue.time >= beforeReload.time, JSON.stringify({ before: { coins: beforeReload.coins, buildings: beforeReload.buildings, grid: beforeReload.grid, huntNode: beforeReload.huntNode, lumberNode: beforeReload.lumberNode, time: beforeReload.time }, after: afterContinue, sameNodes }));
  }

  check('no browser console errors during desktop playtest', report.consoleErrors.length === 0, report.consoleErrors.slice(0, 3).join(' | '));

  check('no uncaught page errors during desktop playtest', report.pageErrors.length === 0, report.pageErrors.slice(0, 2).join(' | '));
  await ctx.close();
}

async function runMobile() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const mErrors = [];
  page.on('pageerror', (e) => { mErrors.push(e.message); report.pageErrors.push('[mobile] ' + (e.stack || e.message)); });
  page.on('console', (m) => { if (m.type() === 'error') { mErrors.push(m.text()); report.consoleErrors.push('[mobile] ' + m.text()); } });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const mShot = async (name, wait = 300) => {
    await sleep(wait);
    await page.screenshot({ path: path.join(artifacts, name) });
    report.screenshots.push(name);
    console.log('SHOT  ' + name);
  };
  await page.goto(srv.url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ember && window.__ember.ready === true, null, { timeout: 120000 });
  await page.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 30000 });
  await sleep(800);

  // start menu + options on a phone-sized screen
  const mStart = await ev(() => {
    const el = document.getElementById('start-menu');
    const card = el.querySelector('.start-card').getBoundingClientRect();
    const play = document.getElementById('btn-play').getBoundingClientRect();
    const elAtPlay = document.elementFromPoint(Math.round(play.x + play.width / 2), Math.round(play.y + play.height / 2));
    return {
      hidden: el.hidden,
      bodyClass: document.body.className,
      card: { x: Math.round(card.x), y: Math.round(card.y), w: Math.round(card.width), h: Math.round(card.height) },
      play: { x: Math.round(play.x), y: Math.round(play.y), w: Math.round(play.width), h: Math.round(play.height) },
      vw: innerWidth, vh: innerHeight,
      overflowX: document.documentElement.scrollWidth - innerWidth,
      playOnTop: !!elAtPlay && !!elAtPlay.closest('#btn-play'),
      scrollY: el.scrollTop,
    };
  });
  report.mobile.startMenu = mStart;
  check('mobile: start menu fits the 390x844 viewport with a large tappable Start Building button', !mStart.hidden && mStart.bodyClass.includes('in-menu') && mStart.card.x >= 0 && mStart.card.x + mStart.card.w <= mStart.vw && mStart.card.y >= 0 && mStart.card.y + mStart.card.h <= mStart.vh && mStart.play.h >= 44 && mStart.play.w >= 200 && mStart.overflowX <= 0 && mStart.playOnTop && mStart.scrollY === 0, JSON.stringify(mStart));
  await mShot('mobile-00-start-menu.png', 300);

  await page.locator('#btn-options').tap();
  await sleep(380);
  const mOpt = await ev(() => {
    const el = document.getElementById('settings-modal');
    const card = el.querySelector('.settings-card').getBoundingClientRect();
    const body = el.querySelector('.settings-body');
    const cards = Array.from(el.querySelectorAll('.preset-card')).map((c) => ({ id: c.dataset.preset, w: Math.round(c.getBoundingClientRect().width), h: Math.round(c.getBoundingClientRect().height) }));
    return {
      hidden: el.hidden,
      cards,
      card: { x: Math.round(card.x), y: Math.round(card.y), w: Math.round(card.width), h: Math.round(card.height) },
      vw: innerWidth, vh: innerHeight,
      bodyOverflowX: body.scrollWidth - body.clientWidth,
      bodyScrollable: body.scrollHeight > body.clientHeight,
      overflowX: document.documentElement.scrollWidth - innerWidth,
    };
  });
  report.mobile.options = mOpt;
  check('mobile: options opens as a single-column scrollable sheet with all four presets and no horizontal overflow', !mOpt.hidden && mOpt.cards.length === 4 && mOpt.cards.every((c) => c.w > 250 && c.w <= mOpt.card.w) && mOpt.card.x >= 0 && mOpt.card.y >= 0 && mOpt.card.x + mOpt.card.w <= mOpt.vw && mOpt.card.y + mOpt.card.h <= mOpt.vh + 1 && mOpt.bodyOverflowX <= 0 && mOpt.bodyScrollable && mOpt.overflowX <= 0, JSON.stringify(mOpt));
  await mShot('mobile-00-options.png', 300);
  await page.locator('#settings-modal .modal-head .insp-close').tap();
  await sleep(300);
  const mClosed = await ev(() => ({ hidden: document.getElementById('settings-modal').hidden, startHidden: document.getElementById('start-menu').hidden }));
  check('mobile: closing options returns to the start menu', mClosed.hidden === true && mClosed.startHidden === false, JSON.stringify(mClosed));
  await page.locator('#btn-play').tap();
  await sleep(900);
  const mStarted = await ev(() => ({ startHidden: document.getElementById('start-menu').hidden, bodyClass: document.body.className, topbar: getComputedStyle(document.getElementById('topbar')).display, dock: getComputedStyle(document.getElementById('dock')).display, menuOpen: window.__ember.settings().menuOpen }));
  check('mobile: tapping Start Building hides the start menu and shows the HUD', mStarted.startHidden && !mStarted.bodyClass.includes('in-menu') && mStarted.topbar !== 'none' && mStarted.dock !== 'none' && mStarted.menuOpen === false, JSON.stringify(mStarted));
  await sleep(300);

  const metrics = await ev(() => {
    const r = (id) => { const el = document.getElementById(id); const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), display: getComputedStyle(el).display }; };
    return { innerW: window.innerWidth, innerH: window.innerHeight, scrollW: document.documentElement.scrollWidth, dpr: window.devicePixelRatio, topbar: r('topbar'), ledger: r('ledger'), objectives: r('objectives'), dock: r('dock'), cam: r('camera-controls'), hint: r('tool-hint') };
  });
  report.mobile.metrics = metrics;
  check('mobile: no horizontal page overflow', metrics.scrollW <= metrics.innerW + 1, `scrollW=${metrics.scrollW} innerW=${metrics.innerW}`);
  check('mobile: top bar fits and wraps cleanly', metrics.topbar.x >= 0 && metrics.topbar.w === metrics.innerW && metrics.topbar.h <= 130, JSON.stringify(metrics.topbar));
  check('mobile: dock and camera controls sit within viewport', metrics.dock.x >= 0 && metrics.dock.x + metrics.dock.w <= metrics.innerW && metrics.cam.x >= 0 && metrics.cam.x + metrics.cam.w <= metrics.innerW && metrics.cam.y >= 0, JSON.stringify({ dock: metrics.dock, cam: metrics.cam }));
  check('mobile: camera controls sit above the dock without overlapping', metrics.cam.y + metrics.cam.h <= metrics.dock.y + 1, `camBottom=${metrics.cam.y + metrics.cam.h} dockTop=${metrics.dock.y}`);
  await mShot('mobile-01-initial.png', 400);

  await page.locator(".speed-btn[data-speed='0']").tap();
  await sleep(320);
  const pausedM = await ev(() => window.__ember.snapshot().paused);
  check('mobile: pause button pauses the game', pausedM === true, 'paused=' + pausedM);

  const sM = await ev(() => JSON.parse(JSON.stringify(window.__ember.snapshot())));
  const houseId = sM.buildings.find((b) => b.type === 'house').id;
  let tapped = null;
  for (const y of [1.0, 1.6, 0.6, 2.0, 0.4, 2.4]) {
    const pt = await ev(([id, yy]) => window.__ember.screenOfBuilding(id, yy), [houseId, y]);
    if (!pt || pt.x < 4 || pt.y < 4 || pt.x > metrics.innerW - 4 || pt.y > metrics.innerH - 4) continue;
    const cover = await ev(([x, yy]) => { const el = document.elementFromPoint(x, yy); return el ? (el.id || el.tagName) : 'none'; }, [pt.x, pt.y]);
    if (cover !== 'scene') { console.log('INFO  mobile tap target at y=' + y + ' blocked by ' + cover + ' pt=' + JSON.stringify(pt)); continue; }
    await page.touchscreen.tap(pt.x, pt.y);
    await sleep(380);
    const sel = await ev(() => window.__ember.probes().selected);
    if (sel === houseId) { tapped = { y, pt }; break; }
  }
  check('mobile: tapping a house selects it', !!tapped, tapped ? `tap y=${tapped.y} at ${JSON.stringify(tapped.pt)}` : 'no tap selected the house');
  if (tapped) {
    const sheet = await ev(() => {
      const el = document.getElementById('inspector');
      const b = el.getBoundingClientRect();
      return { hidden: el.hidden, rect: { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }, dockDisplay: getComputedStyle(document.getElementById('dock')).display, bodyClass: document.body.className, cards: el.querySelectorAll('.addon-card').length };
    });
    report.mobile.sheet = sheet;
    check('mobile: inspector opens as a bottom sheet with 3 yard choices and hides the dock', !sheet.hidden && sheet.cards === 3 && sheet.dockDisplay === 'none' && sheet.bodyClass.includes('inspecting') && sheet.rect.x >= 0 && sheet.rect.x + sheet.rect.w <= metrics.innerW && sheet.rect.y >= 0 && sheet.rect.y + sheet.rect.h <= metrics.innerH + 1, JSON.stringify(sheet));
    await mShot('mobile-02-inspector.png', 400);
    await page.locator("#inspector [data-action='addon'][data-addon='coop']").tap({ timeout: 5000 }).catch((e) => console.log('INFO  coop tap failed: ' + e.message.split('\n')[0]));
    await sleep(320);
    const sM2 = await ev(() => JSON.parse(JSON.stringify(window.__ember.snapshot())));
    const hM = sM2.buildings.find((b) => b.id === houseId);
    check('mobile: tapping Chicken Coop adds the yard for 30 coins', hM.addon === 'coop' && sM2.coins === sM.coins - 30, `addon=${hM.addon} coins ${sM.coins}->${sM2.coins}`);
    await page.locator('#inspector .insp-close').tap({ timeout: 5000 }).catch((e) => console.log('INFO  close tap failed: ' + e.message.split('\n')[0]));
    await sleep(340);
    const closed = await ev(() => ({ hidden: document.getElementById('inspector').hidden, dockDisplay: getComputedStyle(document.getElementById('dock')).display, bodyClass: document.body.className }));
    check('mobile: closing the sheet restores the dock', closed.hidden === true && closed.dockDisplay !== 'none' && !closed.bodyClass.includes('inspecting'), JSON.stringify(closed));
  } else {
    check('mobile: inspector opens as a bottom sheet with 3 yard choices and hides the dock', false, 'house was not selected');
    check('mobile: tapping Chicken Coop adds the yard for 30 coins', false, 'house was not selected');
    check('mobile: closing the sheet restores the dock', false, 'house was not selected');
  }

  // place a Water Well with real touches
  await page.locator("#dock-tabs [data-cat='farming']").tap();
  await sleep(200);
  await page.locator("#dock-cards [data-type='well']").tap();
  await sleep(220);
  const toolM = await ev(() => window.__ember.tool());
  let placedM = null;
  for (const [gx, gz] of [[16, 16], [17, 16], [16, 17], [17, 17], [18, 16], [18, 17], [15, 17], [19, 16], [20, 20], [22, 22]]) {
    const info = await ev(([x, z]) => {
      const occupied = !!window.__ember.engine.getBuildingAt(x, z);
      const pt = window.__ember.screenOfCell(x, z, 0.1);
      const el = document.elementFromPoint(pt.x, pt.y);
      return { occupied, pt, cover: el ? (el.id || el.tagName) : 'none', w: window.innerWidth, h: window.innerHeight };
    }, [gx, gz]);
    if (info.occupied || info.cover !== 'scene' || info.pt.x < 8 || info.pt.y < 8 || info.pt.x > info.w - 8 || info.pt.y > info.h - 8) continue;
    const beforeM = await ev(() => JSON.parse(JSON.stringify(window.__ember.snapshot())));
    await page.touchscreen.tap(info.pt.x, info.pt.y);
    await sleep(360);
    const afterM = await ev(() => JSON.parse(JSON.stringify(window.__ember.snapshot())));
    const fresh = afterM.buildings.find((b) => b.type === 'well' && b.gx === gx && b.gz === gz);
    if (fresh) { placedM = { gx, gz, coinsBefore: beforeM.coins, coinsAfter: afterM.coins, id: fresh.id }; break; }
    console.log('INFO  mobile tap at cell ' + gx + ',' + gz + ' did not place a well (cover=' + info.cover + ')');
  }
  check('mobile: tapping the map with Water Well tool places it and charges 40 coins', !!placedM && placedM.coinsBefore - placedM.coinsAfter === 40, placedM ? JSON.stringify(placedM) : `tool=${toolM}, no visible free cell worked`);
  await ev(() => { window.__ember.advance(0.25); });
  await mShot('mobile-03-placed.png', 500);
  // Zones tab and a residential brush on a phone-sized screen
  await page.locator("#dock-tabs [data-cat='zones']").tap();
  await sleep(280);
  const mZones = await ev(() => ({
    active: document.querySelector('#dock-tabs .dock-tab.is-active')?.dataset.cat,
    cards: Array.from(document.querySelectorAll('#dock-cards .build-card')).map((c) => c.dataset.type),
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }));
  await page.locator("#dock-cards [data-type='zone_residential']").tap();
  await sleep(260);
  const mZoneTool = await ev(() => ({ tool: window.__ember.tool(), hint: !document.getElementById('tool-hint').hidden }));
  check('mobile: Zones tab offers the six brushes and tapping Residential arms the zone tool', mZones.active === 'zones' && mZones.cards.join(',') === 'zone_residential,zone_woodcutting,zone_reforestation,zone_foraging,zone_fishing,zone_patrol,zone_none,demolish' && mZoneTool.tool === 'zone_residential' && mZoneTool.hint === true && mZones.scrollW <= mZones.innerW + 1, JSON.stringify({ ...mZones, tool: mZoneTool }));
  await mShot('mobile-04-zones.png', 400);
  check('mobile: no console or page errors', mErrors.length === 0, mErrors.slice(0, 3).join(' | '));
  await ctx.close();
}

try {
  await runDesktop();
} catch (err) {
  console.error('DESKTOP PLAYTEST ERROR', err && err.stack ? err.stack : err);
  report.fatalDesktop = String(err && err.stack ? err.stack : err);
  failCount += 1;
}
try {
  await runMobile();
} catch (err) {
  console.error('MOBILE PLAYTEST ERROR', err && err.stack ? err.stack : err);
  report.fatalMobile = String(err && err.stack ? err.stack : err);
  failCount += 1;
}

report.passCount = passCount;
report.failCount = failCount;
report.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(artifacts, 'playtest-report.json'), JSON.stringify(report, null, 2));
console.log(`RESULT  ${passCount} passed, ${failCount} failed`);
await browser.close();
await srv.close();
process.exit(failCount > 0 ? 1 : 0);
