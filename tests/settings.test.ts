import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRESET_ID, DEFAULT_SETTINGS, PRESET_DEFS, PRESET_ORDER, SETTINGS_STORAGE_KEY, clampSettings,
  detectPresetForGpu, loadSettings, matchPreset, presetDisplayName, presetSpecs, saveSettings,
  settingsSummary, shadowMapSize, shortGpuName, type GraphicsSettings,
} from '../src/settings';

function memStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => { map.set(k, v); },
    dump: () => Object.fromEntries(map),
  };
}

describe('graphics presets', () => {
  it('offers four hardware presets ordered from AMD Radeon 680M 3 GB VRAM to RTX 8 GB VRAM', () => {
    expect(PRESET_ORDER).toEqual(['680m', 'gtx1650', 'rtx3060', 'rtx8g']);
    const low = PRESET_DEFS['680m'];
    const top = PRESET_DEFS.rtx8g;
    expect(low.name).toContain('AMD Radeon 680M');
    expect(low.vram).toBe('3 GB VRAM');
    expect(top.name).toContain('RTX');
    expect(top.vram).toBe('8 GB VRAM');
    for (const id of PRESET_ORDER) {
      expect(PRESET_DEFS[id].id).toBe(id);
      expect(PRESET_DEFS[id].name.length).toBeGreaterThan(6);
      expect(PRESET_DEFS[id].description.length).toBeGreaterThan(10);
    }
  });

  it('raises resolution, pixel ratio and shadow quality from mobile 680M toward RTX 8 GB', () => {
    const rank = { off: 0, low: 1, medium: 2, high: 3, ultra: 4 } as const;
    for (let i = 1; i < PRESET_ORDER.length; i++) {
      const a = PRESET_DEFS[PRESET_ORDER[i - 1]].settings;
      const b = PRESET_DEFS[PRESET_ORDER[i]].settings;
      expect(b.resolutionScale).toBeGreaterThanOrEqual(a.resolutionScale);
      expect(b.maxPixelRatio).toBeGreaterThanOrEqual(a.maxPixelRatio);
      expect(rank[b.shadows]).toBeGreaterThanOrEqual(rank[a.shadows]);
      expect(b.frameRateCap).toBeGreaterThanOrEqual(a.frameRateCap);
      expect(shadowMapSize(b.shadows)).toBeGreaterThanOrEqual(shadowMapSize(a.shadows));
    }
    expect(PRESET_DEFS['680m'].settings.frameGen).toBe('off');
    expect(PRESET_DEFS.gtx1650.settings.frameGen).toBe('off');
    expect(PRESET_DEFS.rtx3060.settings.frameGen).toBe('off');
    expect(PRESET_DEFS.rtx8g.settings.frameGen).toBe('2x');
    expect(PRESET_DEFS.rtx8g.settings.showFps).toBe(true);
  });

  it('defaults to the Desktop · RTX 3060 preset with frame generation off', () => {
    expect(DEFAULT_PRESET_ID).toBe('rtx3060');
    expect(DEFAULT_SETTINGS.preset).toBe('rtx3060');
    expect(DEFAULT_SETTINGS.frameGen).toBe('off');
    expect(DEFAULT_SETTINGS.shadows).toBe('high');
    expect(clampSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(clampSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(clampSettings('nonsense')).toEqual(DEFAULT_SETTINGS);
  });

  it('maps shadow quality to increasing shadow-map sizes', () => {
    expect(shadowMapSize('off')).toBe(0);
    expect(shadowMapSize('low')).toBe(1024);
    expect(shadowMapSize('medium')).toBe(2048);
    expect(shadowMapSize('high')).toBe(2048);
    expect(shadowMapSize('ultra')).toBe(4096);
  });
});

describe('settings validation, presets and persistence', () => {
  it('sanitizes and clamps stored values, starting from a valid stored preset', () => {
    const s = clampSettings({
      preset: '680m',
      resolutionScale: 9,
      maxPixelRatio: 0.1,
      exposure: 5,
      shadows: 'mega',
      frameGen: '4x',
      frameRateCap: 33,
      showFps: 'yes',
    });
    expect(s.resolutionScale).toBe(1);
    expect(s.maxPixelRatio).toBe(0.75);
    expect(s.exposure).toBe(1.3);
    // invalid fields keep the stored preset's value
    expect(s.shadows).toBe('low');
    expect(s.frameGen).toBe('off');
    expect(s.frameRateCap).toBe(30);
    expect(s.showFps).toBe(false);
    expect(s.preset).toBe('custom');
  });

  it('detects a preset match and falls back to custom once a quality value changes', () => {
    const top: GraphicsSettings = { ...PRESET_DEFS.rtx8g.settings, preset: 'rtx8g' };
    expect(matchPreset(top)).toBe('rtx8g');
    expect(matchPreset({ ...top, frameGen: 'off' })).toBe('custom');
    expect(matchPreset({ ...top, resolutionScale: 0.9 })).toBe('custom');
    expect(matchPreset({ ...top, shadows: 'high' })).toBe('custom');
    // FPS badge is a display preference and does not break the preset match
    expect(matchPreset({ ...top, showFps: false })).toBe('rtx8g');
    const mid: GraphicsSettings = { ...PRESET_DEFS.gtx1650.settings, preset: 'gtx1650' };
    expect(matchPreset(mid)).toBe('gtx1650');
  });

  it('loads defaults when storage is empty or corrupt and round-trips saved settings', () => {
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(memStorage())).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(memStorage({ [SETTINGS_STORAGE_KEY]: '{not json' }))).toEqual(DEFAULT_SETTINGS);

    const st = memStorage();
    const saved: GraphicsSettings = { ...PRESET_DEFS['680m'].settings, preset: '680m' };
    saveSettings(saved, st);
    expect(st.dump()[SETTINGS_STORAGE_KEY]).toContain('"preset":"680m"');
    expect(loadSettings(st)).toEqual(saved);

    // a stored preset with only partial fields gets its preset values filled in
    const low = clampSettings({ preset: 'rtx8g', showFps: false });
    expect(low.preset).toBe('rtx8g');
    expect(low.shadows).toBe('ultra');
    expect(low.frameGen).toBe('2x');
    expect(low.showFps).toBe(false);
  });

  it('suggests hardware presets from WebGL renderer strings', () => {
    expect(detectPresetForGpu('ANGLE (AMD, AMD Radeon 680M (0x1681) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('680m');
    expect(detectPresetForGpu('Intel(R) Iris(R) Xe Graphics')).toBe('680m');
    expect(detectPresetForGpu('ANGLE (NVIDIA, NVIDIA GeForce GTX 1650/PCIe/SSE2, OpenGL 4.6)')).toBe('gtx1650');
    expect(detectPresetForGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('rtx3060');
    expect(detectPresetForGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('rtx8g');
    expect(detectPresetForGpu('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)')).toBe('rtx3060');
    expect(detectPresetForGpu(null)).toBe('rtx3060');
  });

  it('formats labels and summaries for the menus', () => {
    expect(presetDisplayName('680m')).toContain('680M');
    expect(presetDisplayName('custom')).toBe('Custom');
    expect(presetSpecs(PRESET_DEFS['680m'].settings)).toContain('70% res');
    expect(presetSpecs(PRESET_DEFS.rtx8g.settings)).toContain('frame gen 2×');
    const sum = settingsSummary({ ...PRESET_DEFS.rtx8g.settings, preset: 'rtx8g' });
    expect(sum).toContain('4096px');
    expect(sum).toContain('120 FPS cap');
    expect(sum).toContain('Frame Gen 2×');
    expect(shortGpuName('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)')).toContain('RTX 3060');
    expect(shortGpuName('')).toBe('Unknown GPU');
  });
});
