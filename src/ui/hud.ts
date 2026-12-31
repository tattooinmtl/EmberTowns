import {
  ADDONS, ADDON_ORDER, BAKERY_CYCLE, BAKERY_MODE_LABEL, BUILDING_DEFS, BUILD_ORDER, CAMP_RADIUS, CAMP_ZONE_RADIUS,
  CATEGORIES, DEMOLISH_REFUND, FARM_CYCLES, FARMS, FIELD_CYCLE, FORESTER_PLANT_CYCLE, FORESTER_SMALL_RADIUS,
  HOUSE_CAPACITY, MANOR_GROW_BONUS, MANOR_RADIUS, MANOR_TAX_BONUS, MARKETS, MILL_CYCLE, NODE_DEFS, PARCEL_DEFS,
  PARCEL_ORDER, PARK_BENCHES, PARK_BENCH_SEATS, PARK_GROW_BONUS, PAVED_ROAD_GROW_BONUS, RESOURCES, RES_BY_KEY,
  SCHOOL_GROW_BONUS, SCHOOL_SEATS, SCHOOL_TAX_BONUS, SLAUGHTER_CYCLE, STORAGE_CAP, TAX_CYCLE, TAX_PER_POP,
  WELL_RADIUS, ZONE_DEFS, ZONE_ORDER, marketPrice,
} from '../sim/config';
import { buildingsCoveredByWell } from '../sim/engine';
import type {
  AddonType, BakeryMode, Building, BuildingType, CategoryId, ParcelId, ResourceKey, Snapshot, ZoneType,
} from '../sim/types';
import { isZoneTool, zoneOfTool, type Tool } from '../render/world';

export type CameraCmd = 'rotl' | 'rotr' | 'zoomin' | 'zoomout' | 'home';
export type ToastTone = 'info' | 'ok' | 'warn' | 'goal';

export interface HudCallbacks {
  onSelectTool(tool: Tool | null): void;
  onBuyParcel(id: ParcelId): void;
  onAddon(id: string, addon: AddonType): void;
  onBakeryMode(id: string, mode: BakeryMode): void;
  onDemolish(id: string): void;
  onCloseInspector(): void;
  onSpeed(speed: number): void;
  onCamera(cmd: CameraCmd): void;
  onToggleHelp(open: boolean): void;
}

interface StatCell {
  k: string;
  v: string;
  cls?: string;
  wide?: boolean;
}

const MARKET_TYPES: BuildingType[] = ['general_store', 'meat_market', 'street_vendor', 'community_market'];
const BAKERY_MODES: BakeryMode[] = ['auto', 'bread', 'cake'];

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function must<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error('Missing HUD element #' + id);
  return el as T;
}

export class Hud {
  private readonly cb: HudCallbacks;
  private readonly topbar: HTMLElement;
  private readonly ledger: HTMLElement;
  private readonly objectives: HTMLElement;
  private readonly objectivesHead: HTMLButtonElement;
  private readonly objectivesCount: HTMLElement;
  private readonly objectivesList: HTMLElement;
  private readonly toasts: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly inspector: HTMLElement;
  private readonly dock: HTMLElement;
  private readonly dockTabs: HTMLElement;
  private readonly dockCards: HTMLElement;
  private readonly cameraControls: HTMLElement;
  private readonly helpModal: HTMLElement;
  private readonly btnHelp: HTMLButtonElement;
  private readonly speedBtns: HTMLButtonElement[];

  private readonly statClock: HTMLElement;
  private readonly statCoins: HTMLElement;
  private readonly statPop: HTMLElement;
  private readonly statJobs: HTMLElement;
  private readonly statWater: HTMLElement;
  private readonly statPopBox: HTMLElement;
  private readonly statJobsBox: HTMLElement;
  private readonly statWaterBox: HTMLElement;

  private readonly resChips = new Map<ResourceKey, { chip: HTMLElement; val: HTMLElement; cap: HTMLElement }>();
  private readonly lastRes: Partial<Record<ResourceKey, number>> = {};

  private activeTool: Tool | null = null;
  private category: CategoryId = CATEGORIES[0].id;
  private selectedId: string | null = null;
  private inspectorKey = '';
  private inspScroll = 0;
  private goalKey = '';
  private prevDone = new Set<string>();
  private goalsSeen = false;

  constructor(cb: HudCallbacks) {
    this.cb = cb;
    this.topbar = must('topbar');
    this.ledger = must('ledger');
    this.objectives = must('objectives');
    this.objectivesHead = must<HTMLButtonElement>('objectives-head');
    this.objectivesCount = must('objectives-count');
    this.objectivesList = must('objectives-list');
    this.toasts = must('toasts');
    this.hint = must('tool-hint');
    this.inspector = must('inspector');
    this.dock = must('dock');
    this.dockTabs = must('dock-tabs');
    this.dockCards = must('dock-cards');
    this.cameraControls = must('camera-controls');
    this.helpModal = must('help-modal');
    this.btnHelp = must<HTMLButtonElement>('btn-help');
    this.speedBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.speed-btn'));

    this.statClock = must('stat-clock');
    this.statCoins = must('stat-coins');
    this.statPop = must('stat-pop');
    this.statJobs = must('stat-jobs');
    this.statWater = must('stat-water');
    this.statPopBox = this.statPop.parentElement as HTMLElement;
    this.statJobsBox = this.statJobs.parentElement as HTMLElement;
    this.statWaterBox = this.statWater.parentElement as HTMLElement;

    this.buildLedger();
    this.buildTabs();
    this.setCategory(this.category);
    this.bindEvents();
    // On phones the requests list starts folded so it never covers the town.
    if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 900px)').matches) {
      this.objectives.classList.add('is-collapsed');
      this.objectivesHead.setAttribute('aria-expanded', 'false');
    }
    this.measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => this.measure());
      ro.observe(this.topbar);
      ro.observe(this.ledger);
      ro.observe(this.dock);
    }
    window.addEventListener('resize', () => this.measure());
  }

  // ---------------------------------------------------------------- setup

  private buildLedger(): void {
    this.ledger.innerHTML = RESOURCES.map(
      (r) => `<span class='res-chip' data-res='${r.key}' title='${esc(r.name)} (stored / storage cap)'><span class='res-ico'>${r.icon}</span><span class='res-val'>0</span><span class='res-cap'>/ 0</span></span>`,
    ).join('');
    for (const r of RESOURCES) {
      const chip = this.ledger.querySelector<HTMLElement>(`[data-res='${r.key}']`);
      if (!chip) continue;
      this.resChips.set(r.key, {
        chip,
        val: chip.querySelector<HTMLElement>('.res-val') as HTMLElement,
        cap: chip.querySelector<HTMLElement>('.res-cap') as HTMLElement,
      });
    }
  }

  private buildTabs(): void {
    this.dockTabs.innerHTML = CATEGORIES.map(
      (c) => `<button class='dock-tab' role='tab' data-cat='${c.id}' title='${esc(c.name)}'><span class='tab-ico'>${c.icon}</span>${esc(c.name)}</button>`,
    ).join('');
  }

  private cardHtml(t: BuildingType): string {
    const def = BUILDING_DEFS[t];
    return `<button class='build-card' data-type='${t}' title='${esc(def.name)} — ${esc(def.desc)}'>` +
      `<span class='card-ico'>${def.icon}</span>` +
      `<span class='card-name'>${esc(def.name)}</span>` +
      `<span class='card-meta'><span class='card-cost'>🪙 ${def.cost}</span><span class='card-size'>${def.w}×${def.d}</span></span>` +
      `</button>`;
  }

  private zoneCardHtml(z: ZoneType): string {
    const def = ZONE_DEFS[z];
    return `<button class='build-card card-zone' data-type='zone_${z}' data-zone='${z}' style='--zone-color:${def.color}' title='${esc(def.name)} zone — ${esc(def.desc)}'>` +
      `<span class='card-ico'>${def.icon}</span>` +
      `<span class='card-name'>${esc(def.name)}</span>` +
      `<span class='card-meta'><span class='card-cost'><span class='zone-dot'></span>Brush</span><span class='card-size'>1×1</span></span>` +
      `</button>`;
  }

  private clearZoneCardHtml(): string {
    return `<button class='build-card card-zone card-zone-clear' data-type='zone_none' title='Clear Zone — click or drag to erase painted zones; houses, camps and fields you built stay.'>` +
      `<span class='card-ico'>🧽</span><span class='card-name'>Clear Zone</span>` +
      `<span class='card-meta'><span class='card-cost'>Brush</span><span class='card-size'>1×1</span></span></button>`;
  }

  private parcelCardHtml(id: ParcelId): string {
    const def = PARCEL_DEFS[id];
    return `<button class='build-card card-parcel' data-parcel='${id}' title='${esc(def.name)} — ${esc(def.desc)}'>` +
      `<span class='card-ico'>${def.icon}</span>` +
      `<span class='card-name'>${esc(def.name)}</span>` +
      `<span class='card-meta'><span class='card-cost'>🪙 ${def.cost}</span><span class='card-size'>+28 tiles</span></span>` +
      `</button>`;
  }

  private demolishCardHtml(): string {
    return `<button class='build-card card-demolish' data-type='demolish' title='Demolish — click a building to remove it (hotkey X). Refunds 40% of the build cost.'>` +
      `<span class='card-ico'>🔨</span>` +
      `<span class='card-name'>Demolish</span>` +
      `<span class='card-meta'><span class='card-cost'>Hotkey X</span></span>` +
      `</button>`;
  }

  private bindEvents(): void {
    this.dockTabs.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-cat]');
      if (!btn) return;
      this.setCategory(btn.dataset.cat as CategoryId);
    });

    this.dockCards.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('.build-card');
      if (!btn || btn.classList.contains('is-built')) return;
      if (btn.dataset.parcel) {
        this.cb.onBuyParcel(btn.dataset.parcel as ParcelId);
        return;
      }
      const type = btn.dataset.type as Tool | undefined;
      if (!type) return;
      const next: Tool | null = this.activeTool === type ? null : type;
      this.cb.onSelectTool(next);
    });

    // Inspector actions respond on pointerdown so a live refresh can never swallow a click.
    const handleInspectorAction = (target: EventTarget | null): void => {
      if (!this.selectedId) return;
      const el = (target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
      if (!el) return;
      const action = el.dataset.action;
      if (action === 'close') this.cb.onCloseInspector();
      else if (action === 'addon') this.cb.onAddon(this.selectedId, el.dataset.addon as AddonType);
      else if (action === 'recipe') this.cb.onBakeryMode(this.selectedId, el.dataset.mode as BakeryMode);
      else if (action === 'demolish') this.cb.onDemolish(this.selectedId);
    };
    this.inspector.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      handleInspectorAction(e.target);
    });
    this.inspector.addEventListener('click', (e) => {
      if (e.detail === 0) handleInspectorAction(e.target);
    });

    for (const btn of this.speedBtns) {
      btn.addEventListener('click', () => this.cb.onSpeed(Number(btn.dataset.speed ?? '1')));
    }

    this.btnHelp.addEventListener('click', () => this.toggleHelp());
    this.helpModal.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-close-help]')) this.closeHelp();
    });

    this.cameraControls.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-cam]');
      if (!btn) return;
      this.cb.onCamera(btn.dataset.cam as CameraCmd);
    });

    this.objectivesHead.addEventListener('click', () => {
      const collapsed = this.objectives.classList.toggle('is-collapsed');
      this.objectivesHead.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    });
  }

  private measure(): void {
    const style = document.documentElement.style;
    const top = this.topbar.getBoundingClientRect().height;
    if (top > 0) style.setProperty('--top-h', `${Math.ceil(top)}px`);
    const led = this.ledger.getBoundingClientRect().height;
    if (led > 0) style.setProperty('--ledger-h', `${Math.ceil(led)}px`);
    const dockRect = this.dock.getBoundingClientRect();
    if (dockRect.height > 0 && dockRect.top > 0) {
      style.setProperty('--dock-h', `${Math.ceil(window.innerHeight - dockRect.top)}px`);
    }
  }

  // ---------------------------------------------------------------- tool + tabs

  setCategory(cat: CategoryId): void {
    this.category = cat;
    for (const tab of this.dockTabs.querySelectorAll<HTMLElement>('.dock-tab')) {
      const on = tab.dataset.cat === cat;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    if (cat === 'zones') {
      this.dockCards.innerHTML =
        ZONE_ORDER.map((z) => this.zoneCardHtml(z)).join('') +
        `<div class='card-sep' aria-hidden='true'></div>` +
        this.clearZoneCardHtml() +
        `<div class='card-sep' aria-hidden='true'></div>` +
        this.demolishCardHtml();
      this.applyToolClasses();
      return;
    }
    if (cat === 'land') {
      this.dockCards.innerHTML = PARCEL_ORDER.map((p) => this.parcelCardHtml(p)).join('');
      this.applyToolClasses();
      return;
    }
    const types = BUILD_ORDER.filter((t) => BUILDING_DEFS[t].category === cat);
    this.dockCards.innerHTML =
      types.map((t) => this.cardHtml(t)).join('') +
      `<div class='card-sep' aria-hidden='true'></div>` +
      this.demolishCardHtml();
    this.applyToolClasses();
  }

  setActiveTool(tool: Tool | null): void {
    this.activeTool = tool;
    this.applyToolClasses();
    if (!tool) {
      this.hint.hidden = true;
      this.hint.innerHTML = '';
      return;
    }
    if (tool === 'demolish') {
      this.hint.innerHTML = `<b>🔨 Demolish</b><span class='sep'>·</span>Click a building to remove it<span class='sep'>·</span>Right-click to cancel`;
    } else if (isZoneTool(tool)) {
      if (tool === 'zone_none') {
        this.hint.innerHTML = `<b>🧽 Clear Zone</b><span class='sep'>·</span>Click or drag to erase painted zones<span class='sep'>·</span>Right-click to cancel`;
      } else {
        const zdef = ZONE_DEFS[zoneOfTool(tool) as ZoneType];
        this.hint.innerHTML = `<b>${zdef.icon} ${esc(zdef.name)} zone</b><span class='sep'>·</span>${esc(zdef.desc)}<span class='sep'>·</span>Click or drag to paint<span class='sep'>·</span>Right-click to cancel`;
      }
    } else if (tool === 'paved_road') {
      this.hint.innerHTML = `<b>🛤️ Paved Road</b><span class='sep'>·</span>Click or drag to pave (🪙 ${BUILDING_DEFS.paved_road.cost})<span class='sep'>·</span>Auto-shapes junctions with dirt and paved neighbours · houses linked to it grow 10% faster<span class='sep'>·</span>Right-click to cancel`;
    } else if (tool === 'road') {
      this.hint.innerHTML = `<b>🛣️ Dirt Road</b><span class='sep'>·</span>Click or drag to paint<span class='sep'>·</span>Paint up to a building to connect it — or place a building beside a road<span class='sep'>·</span>Right-click to cancel`;
    } else {
      const def = BUILDING_DEFS[tool];
      this.hint.innerHTML = `<b>${def.icon} ${esc(def.name)}</b><span class='sep'>·</span>Click to build (🪙 ${def.cost})<span class='sep'>·</span>R rotate<span class='sep'>·</span>Right-click to cancel`;
    }
    this.hint.hidden = false;
  }

  private applyToolClasses(): void {
    for (const card of this.dockCards.querySelectorAll<HTMLElement>('.build-card')) {
      card.classList.toggle('is-active', !!this.activeTool && card.dataset.type === this.activeTool);
    }
  }

  // ---------------------------------------------------------------- per-frame update

  update(snap: Snapshot, selected: Building | null): void {
    this.updateTopbar(snap);
    this.updateLedger(snap);
    this.updateObjectives(snap);
    this.updateDock(snap);
    for (const btn of this.speedBtns) {
      const v = Number(btn.dataset.speed);
      const on = v === 0 ? snap.paused : !snap.paused && snap.speed === v;
      btn.classList.toggle('is-active', on);
    }
    this.renderInspector(snap, selected);
  }

  private updateTopbar(snap: Snapshot): void {
    this.statClock.textContent = `Day ${snap.day} · ${snap.clock}`;
    this.statCoins.textContent = Math.floor(snap.coins).toLocaleString('en-US');
    this.statPop.textContent = `${snap.pop} / ${snap.capacity}`;
    this.statJobs.textContent = `${snap.workers} / ${snap.jobs}`;
    this.statJobsBox.classList.toggle('is-warn', snap.jobs > 0 && snap.workers < snap.jobs);
    this.statJobsBox.classList.toggle('is-good', snap.jobs > 0 && snap.workers >= snap.jobs);
    this.statJobsBox.title = `Workers: ${snap.workers} adults for ${snap.jobs} jobs (${Math.round(snap.staffRatio * 100)}% staffed) · ${snap.children} children (${snap.pupils} at school)`;
    if (snap.water.required === 0) {
      this.statWater.textContent = '—';
      this.statWaterBox.classList.remove('is-warn', 'is-good');
      this.statWaterBox.title = 'Water coverage: no buildings need water yet';
    } else {
      this.statWater.textContent = `${snap.water.covered} / ${snap.water.required}`;
      const allGood = snap.water.covered >= snap.water.required;
      this.statWaterBox.classList.toggle('is-good', allGood);
      this.statWaterBox.classList.toggle('is-warn', !allGood);
      this.statWaterBox.title = `Water coverage: ${snap.water.covered} of ${snap.water.required} buildings needing water are within ${WELL_RADIUS} tiles of a well`;
    }
  }

  private updateLedger(snap: Snapshot): void {
    for (const r of RESOURCES) {
      const refs = this.resChips.get(r.key);
      if (!refs) continue;
      const amount = Math.floor(snap.resources[r.key]);
      refs.val.textContent = String(amount);
      refs.cap.textContent = '/ ' + snap.cap;
      refs.chip.classList.toggle('is-empty', amount <= 0);
      refs.chip.classList.toggle('is-full', amount >= snap.cap);
      const prev = this.lastRes[r.key];
      if (prev !== undefined && amount > prev) {
        refs.chip.classList.remove('pulse');
        void refs.chip.offsetWidth;
        refs.chip.classList.add('pulse');
      }
      this.lastRes[r.key] = amount;
    }
  }

  private updateObjectives(snap: Snapshot): void {
    const goals = snap.goals;
    const done = goals.filter((g) => g.done).length;
    const allDone = done === goals.length;
    this.objectivesCount.textContent = allDone ? 'All done! 🎉' : `${done} / ${goals.length}`;
    this.objectivesCount.classList.toggle('all-done', allDone);
    const key = goals.map((g) => (g.done ? '1' : '0')).join('');
    if (key === this.goalKey) return;
    this.goalKey = key;
    this.objectivesList.innerHTML = goals.map((g) => {
      const just = g.done && this.goalsSeen && !this.prevDone.has(g.id);
      return `<li class='obj-item${g.done ? ' done' : ''}${just ? ' just-done' : ''}'>` +
        `<span class='obj-check'>${g.done ? '✓' : ''}</span>` +
        `<div><div class='obj-title'>${esc(g.title)}</div><div class='obj-hint'>${esc(g.hint)}</div></div>` +
        `</li>`;
    }).join('');
    this.prevDone = new Set(goals.filter((g) => g.done).map((g) => g.id));
    this.goalsSeen = true;
  }

  private updateDock(snap: Snapshot): void {
    const builtUnique = new Set<BuildingType>();
    for (const b of snap.buildings) {
      if (BUILDING_DEFS[b.type].unique) builtUnique.add(b.type);
    }
    for (const card of this.dockCards.querySelectorAll<HTMLElement>('.card-parcel')) {
      const id = card.dataset.parcel as ParcelId;
      const def = PARCEL_DEFS[id];
      if (!def) continue;
      const owned = !!snap.parcels[id];
      card.classList.toggle('is-built', owned);
      card.classList.toggle('cant-afford', !owned && snap.coins < def.cost);
      const costEl = card.querySelector<HTMLElement>('.card-cost');
      if (costEl) costEl.textContent = owned ? 'Surveyed ✓' : `🪙 ${def.cost}`;
    }
    for (const card of this.dockCards.querySelectorAll<HTMLElement>('.build-card')) {
      const type = card.dataset.type as Tool | undefined;
      if (!type || type === 'demolish' || isZoneTool(type)) continue;
      const def = BUILDING_DEFS[type];
      const built = !!def.unique && builtUnique.has(type);
      card.classList.toggle('is-built', built);
      card.classList.toggle('cant-afford', !built && snap.coins < def.cost);
      const costEl = card.querySelector<HTMLElement>('.card-cost');
      if (costEl) costEl.textContent = built ? 'Built' : `🪙 ${def.cost}`;
    }
  }

  // ---------------------------------------------------------------- inspector

  private showsProgress(b: Building): boolean {
    if (b.type === 'house') return b.addon !== 'none';
    return BUILDING_DEFS[b.type].jobs > 0;
  }

  renderInspector(snap: Snapshot, selected: Building | null): void {
    this.selectedId = selected ? selected.id : null;
    if (!selected) {
      if (!this.inspector.hidden) this.inspector.hidden = true;
      this.inspectorKey = '';
      document.body.classList.remove('inspecting');
      return;
    }
    document.body.classList.add('inspecting');
    const key = this.inspectorStructKey(snap, selected);
    if (key !== this.inspectorKey || this.inspector.hidden) {
      const body = this.inspector.querySelector<HTMLElement>('.insp-body');
      if (body) this.inspScroll = body.scrollTop;
      this.inspectorKey = key;
      this.inspector.hidden = false;
      this.inspector.innerHTML = this.buildInspectorHtml(snap, selected);
      const newBody = this.inspector.querySelector<HTMLElement>('.insp-body');
      if (newBody) newBody.scrollTop = this.inspScroll;
    }
    this.updateInspectorLive(selected);
  }

  private updateInspectorLive(b: Building): void {
    const status = this.inspector.querySelector<HTMLElement>('[data-live=status]');
    if (status) status.textContent = b.status;
    const fill = this.inspector.querySelector<HTMLElement>('[data-live=fill]');
    if (fill) fill.style.width = Math.round(Math.max(0, Math.min(1, b.progress)) * 100) + '%';
  }

  private inspectorStructKey(snap: Snapshot, b: Building): string {
    const coins = snap.coins;
    const addonAfford = ADDON_ORDER.map((k) => (coins >= ADDONS[k].cost ? '1' : '0')).join('');
    const res = snap.resources;
    let sig = '';
    switch (b.type) {
      case 'house': sig = `${b.residents}|${snap.pop}|${snap.workers}|${snap.children}|${snap.pupils}`; break;
      case 'school': sig = `${b.pupils}|${snap.pupils}`; break;
      case 'town_hall': sig = `${snap.pop}|${b.income}|${snap.cap}|${snap.pupils}`; break;
      case 'wheat_field': sig = String(Math.floor(res.wheat)); break;
      case 'barley_field': sig = String(Math.floor(res.barley)); break;
      case 'mill': sig = `${Math.floor(res.flour)}|${Math.floor(res.wheat)}|${Math.floor(res.barley)}`; break;
      case 'bakery': sig = `${Math.floor(res.flour)}|${Math.floor(res.eggs)}|${Math.floor(res.bread)}|${Math.floor(res.cake)}`; break;
      case 'storage': sig = String(snap.cap); break;
      case 'sheep_farm': sig = String(Math.floor(res.sheep)); break;
      case 'cattle_farm': sig = String(Math.floor(res.cattle)); break;
      case 'pig_farm': sig = String(Math.floor(res.pigs)); break;
      case 'slaughterhouse': sig = `${Math.floor(res.sheep)}|${Math.floor(res.cattle)}|${Math.floor(res.pigs)}|${Math.floor(res.meat)}`; break;
      default: sig = MARKET_TYPES.includes(b.type) ? `${b.totalSold}|${b.income}` : '';
    }
    const covered = b.type === 'well' ? buildingsCoveredByWell(snap.buildings, b).map((o) => o.id).join(',') : '';
    return [
      b.id, b.type, b.addon, b.bakeryMode, b.tone, b.recipe, b.supplied, covered, addonAfford, sig, Math.round(b.staff * 20),
      b.pavedRoad ? 'p' : '-', snap.manor.houseIds.join(','), snap.nodes.length, snap.zoneCounts.residential, snap.zoneCounts.reforestation,
    ].join('|');
  }

  private buildInspectorHtml(snap: Snapshot, b: Building): string {
    const def = BUILDING_DEFS[b.type];
    const catName = CATEGORIES.find((c) => c.id === def.category)?.name ?? '';
    const cells = this.statCells(snap, b);
    const cellsHtml = cells.length
      ? `<div class='stat-grid'>${cells.map((c) => `<div class='stat-cell${c.wide ? ' wide' : ''}'><span class='k'>${esc(c.k)}</span><span class='v ${c.cls ?? ''}'>${esc(c.v)}</span></div>`).join('')}</div>`
      : '';
    const pct = Math.round(Math.max(0, Math.min(1, b.progress)) * 100);
    const progressHtml = this.showsProgress(b)
      ? `<div class='insp-progress' title='Current cycle progress'><div class='js-progress-fill' data-live='fill' style='width:${pct}%'></div></div>`
      : '';
    let controls = '';
    if (b.type === 'house') controls = this.addonSectionHtml(snap, b);
    else if (b.type === 'bakery') controls = this.bakerySectionHtml(b);
    const wellHtml = b.type === 'well' ? this.coveredSectionHtml(snap, b) : '';
    const refund = b.type === 'town_hall' ? 0 : (b.starter ? 0 : Math.round(def.cost * DEMOLISH_REFUND));
    const demolishHtml = b.type === 'town_hall'
      ? `<button class='btn-danger' disabled title='The Town Hall is a protected landmark'>🏛️ Protected landmark — cannot be demolished</button>`
      : `<button class='btn-danger' data-action='demolish'>🔨 Demolish${refund > 0 ? ` · refund +${refund} 🪙` : ' · no refund'}</button>`;
    return [
      `<div class='insp-head'>`,
      `<div class='insp-icon'>${def.icon}</div>`,
      `<div class='insp-title'><h2>${esc(def.name)}</h2><span class='insp-cat'>${esc(catName)} · ${def.w}×${def.d} tiles</span></div>`,
      `<button class='insp-close' data-action='close' title='Close (Esc)' aria-label='Close inspector'>✕</button>`,
      `</div>`,
      `<div class='insp-body'>`,
      `<div class='insp-status tone-${b.tone}'><span class='dot'></span><span data-live='status'>${esc(b.status)}</span></div>`,
      progressHtml,
      `<p class='insp-desc'>${esc(def.desc)}</p>`,
      cellsHtml,
      wellHtml,
      controls,
      `<p class='insp-anim'><b>Animation:</b> ${esc(def.anim)}</p>`,
      demolishHtml,
      `</div>`,
    ].join('');
  }

  private statCells(snap: Snapshot, b: Building): StatCell[] {
    const def = BUILDING_DEFS[b.type];
    const res = snap.resources;
    const cap = snap.cap;
    const out: StatCell[] = [];
    const staffCell = (): StatCell => ({
      k: 'Staff',
      v: b.staff >= 0.995 ? 'Fully staffed' : `${Math.round(b.staff * 100)}% staffed`,
      cls: b.staff >= 0.995 ? 'good' : b.staff < 0.5 ? 'bad' : undefined,
    });
    switch (b.type) {
      case 'house': {
        const folk = snap.villagers.filter((v) => v.homeId === b.id);
        const kids = folk.filter((v) => v.age === 'child').length;
        out.push({ k: 'Residents', v: `${b.residents} / ${HOUSE_CAPACITY}`, cls: b.residents > 0 ? 'good' : 'bad' });
        if (folk.length > 0) out.push({ k: 'Villagers', v: `${folk.length - kids} adults · ${kids} children` });
        out.push({ k: 'Road', v: b.roadOk ? (b.pavedRoad ? `Connected — paved (+${Math.round(PAVED_ROAD_GROW_BONUS * 100)}% growth)` : 'Connected — dirt') : 'Missing road', cls: b.roadOk ? 'good' : 'bad' });
        out.push({ k: 'Water', v: b.waterOk ? 'Covered by well' : 'No well coverage', cls: b.waterOk ? 'good' : 'bad' });
        if (snap.manor.houseIds.includes(b.id)) out.push({ k: 'Manor', v: `In influence (+${Math.round(MANOR_GROW_BONUS * 100)}% growth)`, cls: 'gold' });
        if (b.zoned) out.push({ k: 'Zone', v: 'Raised by a Residential zone' });
        out.push({ k: 'Yard', v: b.addon === 'none' ? 'None yet' : ADDONS[b.addon].name, cls: b.addon === 'none' ? undefined : 'gold' });
        return out;
      }
      case 'well': {
        out.push({ k: 'Coverage', v: `${b.supplied} building${b.supplied === 1 ? '' : 's'}`, cls: b.supplied > 0 ? 'good' : undefined });
        out.push({ k: 'Radius', v: `${WELL_RADIUS} tiles` });
        out.push({ k: 'Water stored', v: 'Coverage only — no water resource is stored.', wide: true });
        return out;
      }
      case 'road':
      case 'wall':
      case 'gatehouse':
        return [{ k: 'Footprint', v: `${def.w} × ${def.d} tiles` }];
      case 'paved_road':
        return [
          { k: 'Footprint', v: '1 × 1 tiles' },
          { k: 'Link bonus', v: `Houses linked to a paved road grow +${Math.round(PAVED_ROAD_GROW_BONUS * 100)}% faster`, cls: 'gold', wide: true },
        ];
      case 'lumber_camp':
      case 'stonecutter_camp':
      case 'gathering_hut':
      case 'fishing_hut':
      case 'hunting_camp': {
        const nodeType = b.type === 'lumber_camp' ? 'forest' : b.type === 'stonecutter_camp' ? 'stone' : b.type === 'gathering_hut' ? 'berries' : b.type === 'fishing_hut' ? 'fish' : 'game';
        const nd = NODE_DEFS[nodeType];
        const zone = nodeType === 'forest' ? 'Woodcutting' : nodeType === 'berries' ? 'Foraging' : nodeType === 'fish' ? 'Fishing' : null;
        out.push({ k: 'Produces', v: `${nd.yield} ${RES_BY_KEY[nd.resource].name.toLowerCase()} / ${nd.cycle}s`, cls: 'gold' });
        out.push({ k: 'Stored', v: `${Math.floor(res[nd.resource])} / ${cap}`, cls: res[nd.resource] >= cap ? 'bad' : undefined });
        const bound = b.nodeId ? snap.nodes.find((n) => n.id === b.nodeId) : undefined;
        out.push({ k: 'Bound node', v: bound ? `(${bound.gx}, ${bound.gz}) — ${bound.amount} / ${bound.max} left` : 'None — waiting for one in reach', cls: bound ? 'good' : undefined, wide: true });
        out.push({ k: 'Re-bind range', v: zone ? `${CAMP_RADIUS} tiles · ${zone} zone ${CAMP_ZONE_RADIUS}` : `${CAMP_RADIUS} tiles`, wide: true });
        const left = snap.nodes.filter((n) => n.type === nodeType).length;
        out.push({ k: `${nd.name} sites`, v: `${left} on the island` });
        if (nd.regrowEvery > 0) out.push({ k: 'Regrows', v: `1 every ${nd.regrowEvery}s` });
        break;
      }
      case 'forester_camp': {
        const forests = snap.nodes.filter((n) => n.type === 'forest').length;
        out.push({ k: 'Plants', v: `1 forest node / ${FORESTER_PLANT_CYCLE}s`, cls: 'gold' });
        out.push({ k: 'Work area', v: `Reforestation zone ${CAMP_ZONE_RADIUS} tiles · or ${FORESTER_SMALL_RADIUS} tiles around camp`, wide: true });
        out.push({ k: 'Trees planted', v: `${b.cycles}` });
        out.push({ k: 'Forest sites', v: `${forests} on the island` });
        break;
      }
      case 'manor': {
        out.push({ k: 'Influence', v: `Radius ${MANOR_RADIUS} tiles`, cls: 'gold' });
        out.push({ k: 'Houses in influence', v: `${snap.manor.houses}`, cls: snap.manor.houses > 0 ? 'good' : undefined });
        out.push({ k: 'Growth bonus', v: `+${Math.round(MANOR_GROW_BONUS * 100)}% for houses in influence` });
        out.push({ k: 'Tax bonus', v: `+${snap.manor.houses * MANOR_TAX_BONUS} coins each tax collection` });
        break;
      }
      case 'town_hall': {
        const tax = Math.max(1, Math.round(snap.pop * TAX_PER_POP)) + snap.pupils * SCHOOL_TAX_BONUS;
        out.push({ k: 'Next tax', v: `+${tax} coins / ${TAX_CYCLE}s`, cls: 'gold' });
        out.push({ k: 'Taxes collected', v: `+${b.income} coins` });
        out.push({ k: 'Population', v: `${snap.pop} / ${snap.capacity}` });
        out.push({ k: 'Workers / children', v: `${snap.workers} adults · ${snap.children} children` });
        out.push({ k: 'Pupils at school', v: `${snap.pupils} (+${snap.pupils * SCHOOL_TAX_BONUS} coins per tax)` });
        out.push({ k: 'Storage cap', v: `${cap} each` });
        break;
      }
      case 'school': {
        out.push({ k: 'Pupils', v: `${b.pupils} / ${SCHOOL_SEATS} seats`, cls: b.pupils > 0 ? 'gold' : undefined });
        out.push({ k: 'Tax bonus', v: `+${snap.pupils * SCHOOL_TAX_BONUS} coins per tax collection` });
        out.push({ k: 'Growth bonus', v: `+${Math.round(SCHOOL_GROW_BONUS * 100)}% household growth while open` });
        break;
      }
      case 'park': {
        out.push({ k: 'Benches', v: `${PARK_BENCHES} around the pond · ${PARK_BENCHES * PARK_BENCH_SEATS} seats`, cls: 'gold' });
        out.push({ k: 'Pond', v: 'Duck pond with lily pads & reeds' });
        out.push({ k: 'Growth bonus', v: `+${Math.round(PARK_GROW_BONUS * 100)}% household growth while open` });
        break;
      }
      case 'wheat_field':
      case 'barley_field': {
        const key: ResourceKey = b.type === 'wheat_field' ? 'wheat' : 'barley';
        out.push({ k: 'Yield', v: `${RES_BY_KEY[key].name} ×2 / ${FIELD_CYCLE}s`, cls: 'gold' });
        out.push({ k: 'Stored', v: `${Math.floor(res[key])} / ${cap}`, cls: res[key] >= cap ? 'bad' : undefined });
        break;
      }
      case 'mill': {
        out.push({ k: 'Output', v: `2 flour / ${MILL_CYCLE}s`, cls: 'gold' });
        out.push({
          k: 'Current batch',
          v: b.recipe === 'wheat' ? 'Milling wheat' : b.recipe === 'barley' ? 'Milling barley' : b.recipe === 'mixed' ? 'Milling wheat & barley' : 'Waiting for grain',
        });
        out.push({ k: 'Flour stored', v: `${Math.floor(res.flour)} / ${cap}` });
        out.push({ k: 'Grain stock', v: `🌾 ${Math.floor(res.wheat)} · 🌿 ${Math.floor(res.barley)}` });
        break;
      }
      case 'bakery': {
        const modeTxt = b.bakeryMode === 'auto' ? 'Auto (cake with 2+ eggs)' : b.bakeryMode === 'bread' ? 'Bread only' : 'Cake only';
        out.push({ k: 'Recipe', v: modeTxt, cls: 'gold' });
        out.push({ k: 'In the oven', v: b.recipe === 'cake' ? '🎂 Cake' : b.recipe === 'bread' ? '🍞 Bread' : '—' });
        out.push({ k: 'Flour / Eggs', v: `🥣 ${Math.floor(res.flour)} · 🥚 ${Math.floor(res.eggs)}` });
        out.push({ k: 'Bread / Cake', v: `🍞 ${Math.floor(res.bread)} · 🎂 ${Math.floor(res.cake)}` });
        break;
      }
      case 'storage':
        out.push({ k: 'Capacity bonus', v: `+${STORAGE_CAP} to every resource`, cls: 'gold' });
        out.push({ k: 'Town storage cap', v: `${cap}` });
        break;
      case 'sheep_farm':
      case 'cattle_farm':
      case 'pig_farm': {
        const info = FARMS[b.type]!;
        const cycle = FARM_CYCLES[b.type as keyof typeof FARM_CYCLES];
        out.push({ k: 'Produces', v: `+1 ${info.label.replace(/s$/, '')} / ${cycle}s`, cls: 'gold' });
        out.push({ k: 'Stored', v: `${RES_BY_KEY[info.output].icon} ${Math.floor(res[info.output])} / ${cap}` });
        break;
      }
      case 'slaughterhouse': {
        out.push({ k: 'Produces', v: `2 meat / ${SLAUGHTER_CYCLE}s`, cls: 'gold' });
        out.push({ k: 'On the block', v: b.recipe ? RES_BY_KEY[b.recipe as ResourceKey].name : '—' });
        out.push({ k: 'Livestock', v: `🐑 ${Math.floor(res.sheep)} · 🐄 ${Math.floor(res.cattle)} · 🐖 ${Math.floor(res.pigs)}`, wide: true });
        out.push({ k: 'Meat stored', v: `${Math.floor(res.meat)} / ${cap}` });
        break;
      }
      default: {
        if (MARKET_TYPES.includes(b.type)) {
          const md = MARKETS[b.type]!;
          const item = b.recipe as ResourceKey | '';
          out.push({
            k: 'Selling',
            v: item ? `${RES_BY_KEY[item].icon} ${RES_BY_KEY[item].name} · ${marketPrice(b.type, item)} coins` : 'Waiting for goods',
            cls: item ? 'gold' : undefined,
          });
          out.push({ k: 'Sold / earned', v: `${b.totalSold} items · +${b.income} coins` });
          out.push({ k: 'Pace', v: `1 item / ${md.cycle}s` });
          out.push({ k: 'Buyer', v: md.blurb, wide: true });
        }
        break;
      }
    }
    if (def.needsRoad) out.push({ k: 'Road', v: b.roadOk ? 'Connected' : 'Missing road', cls: b.roadOk ? 'good' : 'bad' });
    if (def.needsWater) out.push({ k: 'Water', v: b.waterOk ? 'Covered by well' : 'No well coverage', cls: b.waterOk ? 'good' : 'bad' });
    if (def.jobs > 0) out.push(staffCell());
    return out;
  }

  private addonSectionHtml(snap: Snapshot, b: Building): string {
    const cards = ADDON_ORDER.map((k) => {
      const ad = ADDONS[k];
      const active = b.addon === k;
      const afford = snap.coins >= ad.cost;
      const outName = RES_BY_KEY[ad.output].name.toLowerCase();
      return `<button class='addon-card${active ? ' is-active' : ''}${!active && !afford ? ' cant-afford' : ''}' data-action='addon' data-addon='${k}' title='${esc(ad.desc)}' aria-pressed='${active}'>` +
        `<span class='addon-ico'>${ad.icon}</span>` +
        `<span class='addon-name'>${ad.name}</span>` +
        `<span class='addon-cost'>${active ? '✓ Active' : `🪙 ${ad.cost}`}</span>` +
        `<span class='addon-out'>+1 ${outName} / ${ad.cycle}s</span>` +
        `</button>`;
    }).join('');
    const clear = b.addon !== 'none'
      ? `<button class='link-btn' data-action='addon' data-addon='none'>Clear yard (free)</button>`
      : '';
    return `<div class='insp-section'>` +
      `<div class='section-title'>Yard — choose one</div>` +
      `<div class='addon-grid'>${cards}</div>` +
      clear +
      `<p class='hint'>Pick one yard per house. Switching pays the new yard's cost; clearing is free. The yard only produces while the house has residents.</p>` +
      `</div>`;
  }

  private bakerySectionHtml(b: Building): string {
    const seg = BAKERY_MODES.map(
      (m) => `<button class='seg-btn${b.bakeryMode === m ? ' is-active' : ''}' data-action='recipe' data-mode='${m}' aria-pressed='${b.bakeryMode === m}'>${BAKERY_MODE_LABEL[m]}</button>`,
    ).join('');
    return `<div class='insp-section'>` +
      `<div class='section-title'>Bakery recipe</div>` +
      `<div class='segmented'>${seg}</div>` +
      `<p class='hint'>Auto bakes cake when 2+ eggs are stored, otherwise bread. Bread uses 2 flour for 2 loaves; cake uses 1 flour + 1 egg. A batch already in the oven finishes.</p>` +
      `</div>`;
  }

  private coveredSectionHtml(snap: Snapshot, b: Building): string {
    const covered = buildingsCoveredByWell(snap.buildings, b);
    if (!covered.length) {
      return `<div class='insp-section'><div class='section-title'>Supplied within ${WELL_RADIUS} tiles</div>` +
        `<p class='hint'>Nothing yet. Houses, crop fields and livestock farms must stand within ${WELL_RADIUS} tiles of a well.</p></div>`;
    }
    const groups = new Map<BuildingType, number>();
    for (const o of covered) groups.set(o.type, (groups.get(o.type) ?? 0) + 1);
    const items = [...groups.entries()].map(([t, n]) => {
      const d = BUILDING_DEFS[t];
      return `<div class='covered-item'><span class='c-ico'>${d.icon}</span><span class='c-name'>${esc(d.name)}${n > 1 ? ` ×${n}` : ''}</span><span class='c-x'>✓</span></div>`;
    }).join('');
    return `<div class='insp-section'><div class='section-title'>Supplied within ${WELL_RADIUS} tiles</div><div class='covered-list'>${items}</div></div>`;
  }

  // ---------------------------------------------------------------- toasts + help

  showToast(text: string, tone: ToastTone = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast tone-${tone}`;
    el.textContent = text;
    this.toasts.appendChild(el);
    while (this.toasts.children.length > 4) this.toasts.firstElementChild?.remove();
    window.setTimeout(() => {
      el.classList.add('is-leaving');
      window.setTimeout(() => el.remove(), 320);
    }, tone === 'goal' ? 4400 : 3200);
  }

  toggleHelp(): void {
    if (this.helpModal.hidden) this.openHelp();
    else this.closeHelp();
  }

  openHelp(): void {
    this.helpModal.hidden = false;
    this.cb.onToggleHelp(true);
  }

  closeHelp(): void {
    if (this.helpModal.hidden) return;
    this.helpModal.hidden = true;
    this.cb.onToggleHelp(false);
  }

  isHelpOpen(): boolean {
    return !this.helpModal.hidden;
  }
}
