import {
  DEFAULT_SETTINGS, FRAME_GEN_HINT, PRESET_DEFS, PRESET_ORDER, clampSettings, detectPresetForGpu,
  presetDisplayName, presetSpecs, saveSettings, settingsSummary, shortGpuName,
  type GraphicsSettings, type PresetId,
} from '../settings';
import { MAP_SIZES, MAP_SIZE_LABEL, MAP_SIZE_ORDER, type MapSize } from '../sim/config';
import type { SaveMeta } from '../save';

export interface MenuCallbacks {
  onPlay(): void;
  onContinue(): void;
  onMapSize(size: MapSize): void;
  onOpenHelp(): void;
  onSettingsChange(settings: GraphicsSettings): void;
  getGpu(): string;
}

const MAP_SIZE_AREA: Record<MapSize, string> = { small: 'standard', medium: '2.5× area', large: '5× area' };

function must<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error('Missing menu element #' + id);
  return el as T;
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Start menu, options/settings dialog and graphics preset controls. */
export class MenuUI {
  private readonly cb: MenuCallbacks;
  private settings: GraphicsSettings;

  private readonly startMenu = must('start-menu');
  private readonly startPreset = must('start-preset');
  private readonly startGpu = must('start-gpu');
  private readonly btnPlay = must<HTMLButtonElement>('btn-play');
  private readonly btnContinue = must<HTMLButtonElement>('btn-continue');
  private readonly mapSizeList = must('map-size-list');
  private readonly saveInfo = must('start-save');
  private readonly btnOptions = must<HTMLButtonElement>('btn-options');
  private mapSize: MapSize = 'small';
  private readonly btnHandbook = must<HTMLButtonElement>('btn-handbook');
  private readonly btnSettings = must<HTMLButtonElement>('btn-settings');

  private readonly settingsModal = must('settings-modal');
  private readonly presetList = must('preset-list');
  private readonly presetCurrent = must('preset-current');
  private readonly detectResult = must('detect-result');
  private readonly btnDetect = must<HTMLButtonElement>('btn-detect-gpu');
  private readonly fgSel = must<HTMLSelectElement>('set-framegen');
  private readonly fgHint = must('framegen-hint');
  private readonly fpsCapSel = must<HTMLSelectElement>('set-fpscap');
  private readonly showFpsCheck = must<HTMLInputElement>('set-showfps');
  private readonly resRange = must<HTMLInputElement>('set-resolution');
  private readonly valRes = must('val-res');
  private readonly shadowsSel = must<HTMLSelectElement>('set-shadows');
  private readonly ambientSel = must<HTMLSelectElement>('set-ambient');
  private readonly toneSel = must<HTMLSelectElement>('set-tonemap');
  private readonly exposureRange = must<HTMLInputElement>('set-exposure');
  private readonly valExposure = must('val-exposure');
  private readonly btnFullscreen = must<HTMLButtonElement>('btn-fullscreen');
  private readonly btnReset = must<HTMLButtonElement>('btn-settings-reset');
  private readonly summary = must('settings-summary');

  constructor(cb: MenuCallbacks, initial: GraphicsSettings) {
    this.cb = cb;
    this.settings = clampSettings(initial);
    this.buildPresets();
    this.buildMapSizes();
    this.bindEvents();
    this.syncUI();
    this.syncMapSizes();
    document.body.classList.toggle('in-menu', !this.startMenu.hidden);
  }

  // ---------------------------------------------------------------- public state

  getSettings(): GraphicsSettings {
    return { ...this.settings };
  }

  isStartOpen(): boolean {
    return !this.startMenu.hidden;
  }

  isSettingsOpen(): boolean {
    return !this.settingsModal.hidden;
  }

  showStart(): void {
    this.startMenu.hidden = false;
    document.body.classList.add('in-menu');
  }

  hideStart(): void {
    this.startMenu.hidden = true;
    document.body.classList.remove('in-menu');
  }

  openSettings(): void {
    this.settingsModal.hidden = false;
    this.syncUI();
  }

  closeSettings(): void {
    if (this.settingsModal.hidden) return;
    this.settingsModal.hidden = true;
  }

  setGpuInfo(gpu: string): void {
    this.startGpu.textContent = 'GPU: ' + shortGpuName(gpu);
    this.startGpu.title = gpu;
  }

  getMapSize(): MapSize {
    return this.mapSize;
  }

  /** Show the Continue button and saved-town summary when a valid browser save exists. */
  setSaveInfo(meta: SaveMeta | null): void {
    if (!meta) {
      this.btnContinue.hidden = true;
      this.saveInfo.textContent = 'Autosave: your town is saved in this browser every few seconds.';
      return;
    }
    this.btnContinue.hidden = false;
    this.btnContinue.textContent = `⏩ Continue — Day ${meta.day} · ${meta.buildings} building${meta.buildings === 1 ? '' : 's'} · ${meta.grid}×${meta.grid}`;
    this.saveInfo.textContent = 'A saved town was found in this browser. Continue resumes it — Start Building begins a new town and replaces the save.';
  }

  private buildMapSizes(): void {
    this.mapSizeList.innerHTML = MAP_SIZE_ORDER.map((id) => {
      const grid = MAP_SIZES[id];
      return `<button type="button" class="map-size-btn" data-size="${id}" role="radio" aria-checked="false">
        <span class="map-size-name">${esc(MAP_SIZE_LABEL[id])}</span>
        <span class="map-size-dim">${grid}×${grid} tiles</span>
        <span class="map-size-area">${esc(MAP_SIZE_AREA[id])}</span>
      </button>`;
    }).join('');
  }

  private syncMapSizes(): void {
    const grid = MAP_SIZES[this.mapSize];
    for (const btn of this.mapSizeList.querySelectorAll<HTMLElement>('.map-size-btn')) {
      const on = btn.dataset.size === this.mapSize;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    this.btnPlay.textContent = `▶ Start Building · ${MAP_SIZE_LABEL[this.mapSize]} ${grid}×${grid}`;
  }

  private selectMapSize(id: MapSize): void {
    if (!MAP_SIZE_ORDER.includes(id) || id === this.mapSize) return;
    this.mapSize = id;
    this.syncMapSizes();
    this.cb.onMapSize(id);
  }

  // ---------------------------------------------------------------- setup

  private buildPresets(): void {
    this.presetList.innerHTML = PRESET_ORDER.map((id) => {
      const p = PRESET_DEFS[id];
      return `<button type="button" class="preset-card" data-preset="${id}" role="radio" aria-checked="false">
        <span class="preset-ico" aria-hidden="true">${p.icon}</span>
        <span class="preset-info">
          <span class="preset-name">${esc(p.name)}</span>
          <span class="preset-vram">${esc(p.vram)}</span>
          <span class="preset-desc">${esc(p.description)}</span>
          <span class="preset-specs">${esc(presetSpecs(p.settings))}</span>
        </span>
      </button>`;
    }).join('');
  }

  private bindEvents(): void {
    this.btnPlay.addEventListener('click', () => this.cb.onPlay());
    this.btnContinue.addEventListener('click', () => this.cb.onContinue());
    this.mapSizeList.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('.map-size-btn');
      const id = btn?.dataset.size as MapSize | undefined;
      if (id) this.selectMapSize(id);
    });
    this.btnOptions.addEventListener('click', () => this.openSettings());
    this.btnHandbook.addEventListener('click', () => this.cb.onOpenHelp());
    this.btnSettings.addEventListener('click', () => this.openSettings());

    this.presetList.addEventListener('click', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('.preset-card');
      const id = card?.dataset.preset as PresetId | undefined;
      if (id && PRESET_ORDER.includes(id)) this.selectPreset(id);
    });

    this.settingsModal.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-close-settings]')) this.closeSettings();
    });

    this.resRange.addEventListener('input', () => this.readControls());
    this.exposureRange.addEventListener('input', () => this.readControls());
    for (const sel of [this.shadowsSel, this.ambientSel, this.toneSel, this.fpsCapSel, this.fgSel]) {
      sel.addEventListener('change', () => this.readControls());
    }
    this.showFpsCheck.addEventListener('change', () => this.readControls());

    this.btnDetect.addEventListener('click', () => this.detectGpu());
    this.btnReset.addEventListener('click', () => this.resetDefaults());
    this.btnFullscreen.addEventListener('click', () => this.toggleFullscreen());
    document.addEventListener('fullscreenchange', () => this.updateFullscreenLabel());
  }

  // ---------------------------------------------------------------- mutations

  private selectPreset(id: PresetId): void {
    this.settings = { ...PRESET_DEFS[id].settings, preset: id };
    this.push();
  }

  private readControls(): void {
    const cur = this.settings;
    this.settings = clampSettings({
      preset: cur.preset,
      resolutionScale: Number(this.resRange.value) / 100,
      maxPixelRatio: cur.maxPixelRatio,
      shadows: this.shadowsSel.value,
      ambientDetail: this.ambientSel.value,
      exposure: Number(this.exposureRange.value),
      toneMapping: this.toneSel.value,
      frameRateCap: Number(this.fpsCapSel.value),
      frameGen: this.fgSel.value,
      showFps: this.showFpsCheck.checked,
    });
    this.push();
  }

  private resetDefaults(): void {
    this.settings = { ...DEFAULT_SETTINGS };
    this.push();
  }

  private detectGpu(): void {
    const gpu = this.cb.getGpu() || 'Unknown GPU';
    const suggested = detectPresetForGpu(gpu);
    this.settings = { ...PRESET_DEFS[suggested].settings, preset: suggested };
    this.push(true);
    this.detectResult.textContent = `Detected ${shortGpuName(gpu)} → applied ${PRESET_DEFS[suggested].name} (${PRESET_DEFS[suggested].vram}).`;
    this.detectResult.title = gpu;
  }

  private toggleFullscreen(): void {
    try {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen();
    } catch {
      /* fullscreen can be blocked by the browser or an embedding frame */
    }
  }

  private updateFullscreenLabel(): void {
    this.btnFullscreen.textContent = document.fullscreenElement ? '⛶ Exit Fullscreen' : '⛶ Fullscreen';
  }

  private push(keepDetect = false): void {
    this.syncUI();
    if (!keepDetect) this.detectResult.textContent = '';
    saveSettings(this.settings);
    this.cb.onSettingsChange({ ...this.settings });
  }

  // ---------------------------------------------------------------- rendering

  private syncUI(): void {
    const s = this.settings;
    this.resRange.value = String(Math.round(s.resolutionScale * 100));
    this.exposureRange.value = s.exposure.toFixed(2);
    this.shadowsSel.value = s.shadows;
    this.ambientSel.value = s.ambientDetail;
    this.toneSel.value = s.toneMapping;
    this.fpsCapSel.value = String(s.frameRateCap);
    this.fgSel.value = s.frameGen;
    this.showFpsCheck.checked = s.showFps;

    this.valRes.textContent = `${Math.round(s.resolutionScale * 100)}%`;
    this.valExposure.textContent = `${s.exposure.toFixed(2)}×`;
    this.fgHint.textContent = FRAME_GEN_HINT[s.frameGen];

    for (const card of this.presetList.querySelectorAll<HTMLElement>('.preset-card')) {
      const on = card.dataset.preset === s.preset;
      card.classList.toggle('is-active', on);
      card.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    this.presetCurrent.textContent = s.preset === 'custom' ? 'Custom tweaks' : presetDisplayName(s.preset);
    this.presetCurrent.classList.toggle('is-custom', s.preset === 'custom');
    this.startPreset.textContent = 'Graphics: ' + presetDisplayName(s.preset);
    this.summary.textContent = settingsSummary(s);
    this.updateFullscreenLabel();
  }
}
