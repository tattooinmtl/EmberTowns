import {
  DEFAULT_SETTINGS, FRAME_GEN_HINT, PRESET_DEFS, PRESET_ORDER, clampSettings, detectPresetForGpu,
  presetDisplayName, presetSpecs, saveSettings, settingsSummary, shortGpuName,
  type GraphicsSettings, type PresetId,
} from '../settings';

export interface MenuCallbacks {
  onPlay(): void;
  onOpenHelp(): void;
  onSettingsChange(settings: GraphicsSettings): void;
  getGpu(): string;
}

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
  private readonly btnOptions = must<HTMLButtonElement>('btn-options');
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
    this.bindEvents();
    this.syncUI();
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
