/**
 * Pure graphics-settings model for EmberTowns: hardware presets, clamping,
 * persistence and GPU-based preset detection. No DOM or Three.js imports so it
 * can be unit-tested directly in Node.
 */

export type PresetId = '680m' | 'gtx1650' | 'rtx3060' | 'rtx8g';
export type PresetSetting = PresetId | 'custom';
export type ShadowQuality = 'off' | 'low' | 'medium' | 'high' | 'ultra';
export type AmbientDetail = 'low' | 'medium' | 'high';
export type ToneMappingMode = 'aces' | 'reinhard' | 'linear';
export type FrameRateCap = 30 | 60 | 120 | 0;
export type FrameGenMode = 'off' | '2x';

export interface GraphicsSettings {
  preset: PresetSetting;
  /** Internal resolution multiplier applied on top of the pixel ratio (0.5 - 1). */
  resolutionScale: number;
  /** Upper bound for the device pixel ratio before resolutionScale (0.75 - 2). */
  maxPixelRatio: number;
  shadows: ShadowQuality;
  ambientDetail: AmbientDetail;
  exposure: number;
  toneMapping: ToneMappingMode;
  frameRateCap: FrameRateCap;
  frameGen: FrameGenMode;
  showFps: boolean;
}

export type PresetValues = Omit<GraphicsSettings, 'preset'>;

export interface PresetDef {
  id: PresetId;
  name: string;
  vram: string;
  icon: string;
  description: string;
  settings: PresetValues;
}

export const PRESET_ORDER: PresetId[] = ['680m', 'gtx1650', 'rtx3060', 'rtx8g'];
export const DEFAULT_PRESET_ID: PresetId = 'rtx3060';
export const SETTINGS_STORAGE_KEY = 'embertowns.settings.v1';

export const PRESET_DEFS: Record<PresetId, PresetDef> = {
  '680m': {
    id: '680m',
    name: 'Mobile · AMD Radeon 680M',
    vram: '3 GB VRAM',
    icon: '📱',
    description: 'Integrated APU / thin laptops and handhelds — lighter resolution, short shadows, 30 FPS cap.',
    settings: {
      resolutionScale: 0.7,
      maxPixelRatio: 1,
      shadows: 'low',
      ambientDetail: 'low',
      exposure: 1.04,
      toneMapping: 'aces',
      frameRateCap: 30,
      frameGen: 'off',
      showFps: false,
    },
  },
  gtx1650: {
    id: 'gtx1650',
    name: 'Laptop · GeForce GTX 1650',
    vram: '4 GB VRAM',
    icon: '💻',
    description: 'Entry gaming laptop — balanced 1080p: 2048px PCF shadows, clouds, 60 FPS cap.',
    settings: {
      resolutionScale: 0.85,
      maxPixelRatio: 1.5,
      shadows: 'medium',
      ambientDetail: 'medium',
      exposure: 1.05,
      toneMapping: 'aces',
      frameRateCap: 60,
      frameGen: 'off',
      showFps: false,
    },
  },
  rtx3060: {
    id: 'rtx3060',
    name: 'Desktop · GeForce RTX 3060',
    vram: '6 GB VRAM',
    icon: '🖥️',
    description: 'Mainstream desktop — full resolution, 2048px PCF shadows, clouds and birds, 60 FPS cap.',
    settings: {
      resolutionScale: 1,
      maxPixelRatio: 2,
      shadows: 'high',
      ambientDetail: 'high',
      exposure: 1.06,
      toneMapping: 'aces',
      frameRateCap: 60,
      frameGen: 'off',
      showFps: false,
    },
  },
  rtx8g: {
    id: 'rtx8g',
    name: 'Desktop · GeForce RTX 4070 / 4080',
    vram: '8 GB VRAM',
    icon: '🚀',
    description: 'Enthusiast RTX 8 GB+ — 4096px PCF shadows, 120 FPS cap, Frame Generation 2× and FPS badge.',
    settings: {
      resolutionScale: 1,
      maxPixelRatio: 2,
      shadows: 'ultra',
      ambientDetail: 'high',
      exposure: 1.07,
      toneMapping: 'aces',
      frameRateCap: 120,
      frameGen: '2x',
      showFps: true,
    },
  },
};

export const DEFAULT_SETTINGS: GraphicsSettings = { ...PRESET_DEFS[DEFAULT_PRESET_ID].settings, preset: DEFAULT_PRESET_ID };

export const SHADOW_ORDER: ShadowQuality[] = ['off', 'low', 'medium', 'high', 'ultra'];
export const SHADOW_MAP_SIZES: Record<ShadowQuality, number> = {
  off: 0,
  low: 1024,
  medium: 2048,
  high: 2048,
  ultra: 4096,
};
export const AMBIENT_DETAILS: AmbientDetail[] = ['low', 'medium', 'high'];
export const TONE_MAPPINGS: ToneMappingMode[] = ['aces', 'reinhard', 'linear'];
export const TONE_LABELS: Record<ToneMappingMode, string> = {
  aces: 'ACES Filmic',
  reinhard: 'Reinhard',
  linear: 'Linear',
};
export const FPS_CAPS: FrameRateCap[] = [30, 60, 120, 0];
export const FRAME_GEN_MODES: FrameGenMode[] = ['off', '2x'];

export const FRAME_GEN_HINT: Record<FrameGenMode, string> = {
  off: 'Every presented frame is a full 3D render.',
  '2x': 'Renders the 3D town at half rate and blends the last two frames into extra in-between frames on a 2D overlay (software frame blending, not hardware DLSS/FSR frame generation). The HUD stays sharp.',
};

/** Shadow-map resolution in pixels (0 when shadows are disabled). */
export function shadowMapSize(q: ShadowQuality): number {
  return SHADOW_MAP_SIZES[q];
}


function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

const MATCH_KEYS: Array<Exclude<keyof GraphicsSettings, 'preset' | 'showFps'>> = [
  'resolutionScale',
  'maxPixelRatio',
  'shadows',
  'ambientDetail',
  'exposure',
  'toneMapping',
  'frameRateCap',
  'frameGen',
];

/** Preset whose quality values match these settings, or 'custom' once anything is tweaked. showFps is a display preference and does not break the match. */
export function matchPreset(s: GraphicsSettings): PresetSetting {
  for (const id of PRESET_ORDER) {
    const p = PRESET_DEFS[id].settings;
    let same = true;
    for (const k of MATCH_KEYS) {
      if ((s[k] as unknown) !== (p[k] as unknown)) {
        same = false;
        break;
      }
    }
    if (same) return id;
  }
  return 'custom';
}

/** Validate and clamp arbitrary stored/loaded data into a complete settings object. */
export function clampSettings(raw: unknown): GraphicsSettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawPreset = typeof src.preset === 'string' && PRESET_ORDER.includes(src.preset as PresetId) ? (src.preset as PresetId) : null;
  const out: GraphicsSettings = rawPreset
    ? { ...PRESET_DEFS[rawPreset].settings, preset: rawPreset }
    : { ...DEFAULT_SETTINGS };

  if (isNum(src.resolutionScale)) out.resolutionScale = clamp(round2(src.resolutionScale), 0.5, 1);
  if (isNum(src.maxPixelRatio)) out.maxPixelRatio = clamp(round2(src.maxPixelRatio), 0.75, 2);
  if (typeof src.shadows === 'string' && SHADOW_ORDER.includes(src.shadows as ShadowQuality)) out.shadows = src.shadows as ShadowQuality;
  if (typeof src.ambientDetail === 'string' && AMBIENT_DETAILS.includes(src.ambientDetail as AmbientDetail)) out.ambientDetail = src.ambientDetail as AmbientDetail;
  if (isNum(src.exposure)) out.exposure = clamp(round2(src.exposure), 0.8, 1.3);
  if (typeof src.toneMapping === 'string' && TONE_MAPPINGS.includes(src.toneMapping as ToneMappingMode)) out.toneMapping = src.toneMapping as ToneMappingMode;
  if (isNum(src.frameRateCap) && FPS_CAPS.includes(src.frameRateCap as FrameRateCap)) out.frameRateCap = src.frameRateCap as FrameRateCap;
  if (typeof src.frameGen === 'string' && FRAME_GEN_MODES.includes(src.frameGen as FrameGenMode)) out.frameGen = src.frameGen as FrameGenMode;
  if (typeof src.showFps === 'boolean') out.showFps = src.showFps;

  out.preset = matchPreset(out);
  return out;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadSettings(storage: Pick<StorageLike, 'getItem'> | null = defaultStorage()): GraphicsSettings {
  if (!storage) return { ...DEFAULT_SETTINGS };
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return clampSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: GraphicsSettings, storage: Pick<StorageLike, 'setItem'> | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* storage may be disabled or full */
  }
}

/** Pick the closest hardware preset for a WebGL renderer string. Unknown/software renderers fall back to the default RTX 3060 preset. */
export function detectPresetForGpu(gpu: string | null | undefined): PresetId {
  const g = (gpu || '').toLowerCase();
  if (/680m|radeon\s*(?:\(tm\)\s*)?(?:600|660|680|700|760|780)m|radeon\s*vega|intel|arc\s*a\d|uhd|iris|mali|adreno|apple\s*m/.test(g)) return '680m';
  if (/rtx\s*(?:40|50)\d\d|4070|4080|4090|5070|5080|5090|rtx\s*3080|rtx\s*3090/.test(g)) return 'rtx8g';
  if (/gtx\s*16|gtx\s*10|gtx\s*9|mx\s*\d|quadro\s*p/.test(g)) return 'gtx1650';
  return 'rtx3060';
}

/** Compact human-readable GPU name for the start menu / detect row. */
export function shortGpuName(gpu: string): string {
  const s = gpu.replace(/\s+/g, ' ').trim();
  if (!s) return 'Unknown GPU';
  const m = s.match(/^ANGLE \(([^,]+),\s*([^,()]+?)(?:\(0x[0-9a-f]+\))?(?:\s+Direct3D.*)?(?:,\s*D3D11.*)?\)$/i);
  const inner = m ? `${m[1]} ${m[2]}`.trim() : s.replace(/^ANGLE \((.*)\)$/i, '$1');
  return inner.length > 72 ? inner.slice(0, 69) + '…' : inner;
}

export function presetDisplayName(preset: PresetSetting): string {
  return preset === 'custom' ? 'Custom' : PRESET_DEFS[preset].name;
}

/** One-line summary of a preset's headline quality knobs. */
export function presetSpecs(s: PresetValues): string {
  const res = `${Math.round(s.resolutionScale * 100)}% res`;
  const shadow = s.shadows === 'off' ? 'no shadows' : `${s.shadows} shadows`;
  const amb = `${s.ambientDetail} ambient`;
  const cap = s.frameRateCap === 0 ? 'uncapped FPS' : `${s.frameRateCap} FPS cap`;
  const fg = s.frameGen === 'off' ? 'frame gen off' : 'frame gen 2×';
  return `${res} · ${shadow} · ${amb} · ${cap} · ${fg}`;
}

/** Detailed current-settings summary shown under the options controls. */
export function settingsSummary(s: GraphicsSettings): string {
  const shadow = s.shadows === 'off' ? 'off' : `${s.shadows} (${shadowMapSize(s.shadows)}px)`;
  const cap = s.frameRateCap === 0 ? 'Uncapped FPS' : `${s.frameRateCap} FPS cap`;
  return `Resolution ${Math.round(s.resolutionScale * 100)}% · Pixel ratio ≤ ${s.maxPixelRatio.toFixed(2)}× · Shadows ${shadow} · Ambient ${s.ambientDetail} · ${TONE_LABELS[s.toneMapping]} exposure ${s.exposure.toFixed(2)}× · ${cap} · Frame Gen ${s.frameGen === 'off' ? 'off' : '2×'}`;
}
