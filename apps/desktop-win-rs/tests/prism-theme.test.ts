// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PRISM_THEME_CONFIG, type PrismDesktopExtension, type PrismThemeConfig, type PrismThemePatch } from '../bridge/prismBridge';
import { AmbientStageController } from '../theme/ambientStage';
import { PrismAtelierPanel } from '../theme/atelierPanel';
import { applyPrismThemeToDocument, resolveEffectiveTheme } from '../theme/bootstrap';
import { KimiCompanionStage } from '../theme/companionStage';
import { SonataAudioEngine } from '../theme/sonataAudio';
import {
  hasActiveRunInDocument,
  STREAMING_HOLD_MS,
  STREAMING_LEAVE_MS,
  TitlebarChromeController,
} from '../theme/titlebarChrome';

const currentDir = dirname(fileURLToPath(import.meta.url));
const themeCssPath = resolve(currentDir, '../theme/prism-sonata.css');

function createMockPrismExtension(
  windowControlImpl: PrismDesktopExtension['windowControl'] = vi.fn(async () => false),
): PrismDesktopExtension {
  return {
    getThemeConfig: vi.fn(async () => ({ ...DEFAULT_PRISM_THEME_CONFIG })),
    updateThemeConfig: vi.fn(async (patch: PrismThemePatch) => ({
      ...DEFAULT_PRISM_THEME_CONFIG,
      ...patch,
    })),
    onThemeUpdated: vi.fn(() => () => {}),
    onToggleAtelier: vi.fn(() => () => {}),
    windowControl: windowControlImpl,
    getRuntimeConfig: vi.fn(async () => ({
      serverOrigin: 'http://127.0.0.1:58627',
      serverToken: 'tok',
      embeddedServer: true,
      appVersion: '1.7.2',
    })),
  };
}

describe('Prism Sonata theme resolution and DOM application', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-color-scheme');
    document.documentElement.removeAttribute('data-prism-theme');
    document.documentElement.removeAttribute('data-prism-refraction');
    document.documentElement.removeAttribute('data-prism-ambient');
    document.documentElement.removeAttribute('data-prism-backdrop');
    document.documentElement.style.removeProperty('--prism-glass-opacity');
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('resolves explicit variants and auto mode against color scheme and OS preference', () => {
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'classic' }, 'dark', true)).toBe('classic');
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'nocturne' }, 'light', false)).toBe('nocturne');
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'moonlight' }, 'dark', true)).toBe('moonlight');
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'auto' }, 'dark', false)).toBe('nocturne');
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'auto' }, 'light', true)).toBe('moonlight');
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'auto' }, 'system', true)).toBe('nocturne');
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'auto' }, 'system', false)).toBe('moonlight');
  });

  it('applies dataset attributes and CSS custom properties to documentElement', () => {
    document.documentElement.dataset['colorScheme'] = 'dark';
    const resolved = applyPrismThemeToDocument(document, {
      ...DEFAULT_PRISM_THEME_CONFIG,
      variant: 'auto',
      backdrop: 'acrylic',
      ambientIntensity: 'vivid',
      prismRefraction: true,
      glassOpacity: 0.78,
    }, true);

    expect(resolved).toBe('nocturne');
    expect(document.documentElement.dataset['prismTheme']).toBe('nocturne');
    expect(document.documentElement.dataset['prismRefraction']).toBe('on');
    expect(document.documentElement.dataset['prismAmbient']).toBe('vivid');
    expect(document.documentElement.dataset['prismCompanion']).toBe('full');
    expect(document.documentElement.dataset['prismBackdrop']).toBe('acrylic');
    expect(document.documentElement.style.getPropertyValue('--prism-glass-opacity')).toBe('0.78');

    const classic = applyPrismThemeToDocument(document, {
      ...DEFAULT_PRISM_THEME_CONFIG,
      variant: 'classic',
      prismRefraction: true,
      ambientIntensity: 'vivid',
    }, true);
    expect(classic).toBe('classic');
    expect(document.documentElement.dataset['prismRefraction']).toBe('off');
    expect(document.documentElement.dataset['prismAmbient']).toBe('off');
    expect(document.documentElement.dataset['prismCompanion']).toBe('off');
  });
});

describe('PrismAtelierPanel interactions', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('mounts, toggles, closes on Escape, and emits theme patches for all controls', () => {
    const patches: PrismThemePatch[] = [];
    const audio = new SonataAudioEngine();
    const initial: PrismThemeConfig = { ...DEFAULT_PRISM_THEME_CONFIG };
    const panel = new PrismAtelierPanel(initial, {
      onPatch: (patch) => patches.push(patch),
      audio,
    });

    panel.mount(document.body);
    const aside = document.body.querySelector<HTMLElement>('.prism-atelier');
    expect(aside).not.toBeNull();
    expect(aside?.hidden).toBe(true);

    panel.toggle();
    expect(aside?.hidden).toBe(false);
    expect(aside?.classList.contains('is-open')).toBe(true);

    aside?.querySelector<HTMLButtonElement>('[data-variant="moonlight"]')?.click();
    aside?.querySelector<HTMLButtonElement>('[data-companion="welcome-only"]')?.click();
    aside?.querySelector<HTMLButtonElement>('[data-backdrop="acrylic"]')?.click();
    aside?.querySelector<HTMLButtonElement>('[data-ambient="vivid"]')?.click();

    const slider = aside?.querySelector<HTMLInputElement>('.prism-range');
    if (slider) {
      slider.value = '72';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    }

    const refractionToggle = aside?.querySelector<HTMLInputElement>('[data-toggle="prismRefraction"]');
    if (refractionToggle) {
      refractionToggle.checked = false;
      refractionToggle.dispatchEvent(new Event('change', { bubbles: true }));
    }

    expect(patches).toEqual([
      { variant: 'moonlight' },
      { companionMode: 'welcome-only' },
      { backdrop: 'acrylic' },
      { ambientIntensity: 'vivid' },
      { glassOpacity: 0.72 },
      { prismRefraction: false },
    ]);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(aside?.hidden).toBe(true);

    panel.destroy();
    expect(document.body.querySelector('.prism-atelier')).toBeNull();
  });
});

describe('TitlebarChromeController, AmbientStageController, and SonataAudioEngine', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
    document.documentElement.classList.remove(
      'custom-titlebar',
      'prism-streaming-active',
      'prism-streaming-leaving',
    );
  });

  it('dispatches window controls, atelier toggle, and piano rhythm visibility', async () => {
    const windowControl = vi.fn(async (action: string) => action === 'toggle-maximize');
    const prism = createMockPrismExtension(windowControl);
    const audio = new SonataAudioEngine();
    const onToggleAtelier = vi.fn();
    const chrome = new TitlebarChromeController(prism, audio, onToggleAtelier);

    chrome.mount(document.body);
    const root = document.body.querySelector('.prism-win-chrome');
    expect(root).not.toBeNull();

    root?.querySelector<HTMLButtonElement>('[data-win-action="minimize"]')?.click();
    root?.querySelector<HTMLButtonElement>('[data-win-action="toggle-maximize"]')?.click();
    root?.querySelector<HTMLButtonElement>('[data-win-action="close"]')?.click();
    root?.querySelector<HTMLButtonElement>('.prism-atelier-trigger')?.click();

    await Promise.resolve();
    expect(windowControl).toHaveBeenCalledWith('minimize');
    expect(windowControl).toHaveBeenCalledWith('toggle-maximize');
    expect(windowControl).toHaveBeenCalledWith('close');
    expect(onToggleAtelier).toHaveBeenCalledTimes(1);

    const rhythmBar = root?.querySelector<HTMLElement>('.prism-piano-rhythm');
    expect(rhythmBar?.hidden).toBe(false);

    chrome.pulseRhythmKey();
    expect(document.documentElement.classList.contains('prism-streaming-active')).toBe(true);

    chrome.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, pianoRhythm: false });
    expect(rhythmBar?.hidden).toBe(true);

    chrome.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'classic', pianoRhythm: true });
    expect(rhythmBar?.hidden).toBe(true);

    chrome.destroy();
  });

  it('never intercepts sidebar single-clicks and never maximizes on double-click', () => {
    document.documentElement.classList.add('custom-titlebar');
    document.body.innerHTML = `
      <div class="app custom-titlebar">
        <header class="custom-titlebar">
          <div class="custom-titlebar-safe">
            <div class="custom-titlebar-brand">Kimi Code</div>
          </div>
        </header>
        <aside class="side custom-titlebar">
          <div class="gh"><span class="gh-name">Project A</span></div>
          <div class="se"><span class="t">Session 1</span></div>
        </aside>
      </div>
    `;

    const windowControl = vi.fn(async () => false);
    const prism = createMockPrismExtension(windowControl);
    const chrome = new TitlebarChromeController(prism, new SonataAudioEngine(), vi.fn());
    chrome.mount(document.body);
    windowControl.mockClear();

    const sidebarSession = document.querySelector<HTMLElement>('.se')!;
    const sidebarGroup = document.querySelector<HTMLElement>('.gh')!;
    const titlebarHeader = document.querySelector<HTMLElement>('header.custom-titlebar')!;
    const titlebarBrand = document.querySelector<HTMLElement>('.custom-titlebar-brand')!;

    let clicked = 0;
    sidebarSession.addEventListener('click', () => {
      clicked += 1;
    });

    sidebarSession.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 1, clientX: 20, clientY: 120 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 40, clientY: 140 }));
    sidebarSession.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, detail: 1 }));
    sidebarSession.click();
    expect(clicked).toBe(1);
    expect(windowControl).not.toHaveBeenCalled();

    sidebarGroup.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 2 }));
    titlebarHeader.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 2 }));
    titlebarHeader.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0, detail: 2 }));
    expect(windowControl).not.toHaveBeenCalled();

    titlebarHeader.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 1, clientX: 400, clientY: 16 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, detail: 1 }));
    expect(windowControl).not.toHaveBeenCalled();

    titlebarBrand.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 1, clientX: 30, clientY: 16 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 60, clientY: 16 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    expect(windowControl).not.toHaveBeenCalled();

    titlebarHeader.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 1, clientX: 400, clientY: 16 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 410, clientY: 18 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    expect(windowControl).toHaveBeenCalledWith('start-dragging');

    chrome.destroy();
  });

  it('keeps rainbow streaming active smoothly across pauses and transitions cleanly on exit', () => {
    vi.useFakeTimers();

    document.body.innerHTML = `<div class="a-msg">Old message</div><div class="working-indicator idle"></div>`;
    expect(hasActiveRunInDocument(document)).toBe(false);

    document.body.innerHTML = `<div class="composer-card"><button class="stop"></button></div>`;
    expect(hasActiveRunInDocument(document)).toBe(true);

    document.body.innerHTML = `<div class="working-indicator"></div>`;
    expect(hasActiveRunInDocument(document)).toBe(true);

    document.body.innerHTML = `<div class="think streaming"></div>`;
    expect(hasActiveRunInDocument(document)).toBe(true);

    document.body.innerHTML = '';
    const prism = createMockPrismExtension();
    const audio = new SonataAudioEngine();
    const chrome = new TitlebarChromeController(prism, audio, vi.fn());
    const companion = new KimiCompanionStage(audio, vi.fn());
    chrome.mount(document.body);
    companion.mount(document.body);
    companion.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, companionMode: 'full' }, 'nocturne');

    const compEl = document.body.querySelector<HTMLElement>('.prism-companion')!;

    companion.notifyStreaming();
    chrome.setRunningState(true, () => companion.clearStreaming());
    expect(document.documentElement.classList.contains('prism-streaming-active')).toBe(true);
    expect(compEl.classList.contains('is-streaming')).toBe(true);

    vi.advanceTimersByTime(10_000);
    expect(document.documentElement.classList.contains('prism-streaming-active')).toBe(true);
    expect(compEl.classList.contains('is-streaming')).toBe(true);

    chrome.setRunningState(false);
    vi.advanceTimersByTime(STREAMING_HOLD_MS - 300);
    expect(document.documentElement.classList.contains('prism-streaming-active')).toBe(true);
    chrome.setRunningState(true);
    vi.advanceTimersByTime(5_000);
    expect(document.documentElement.classList.contains('prism-streaming-active')).toBe(true);

    chrome.setRunningState(false);
    vi.advanceTimersByTime(STREAMING_HOLD_MS);
    expect(document.documentElement.classList.contains('prism-streaming-active')).toBe(false);
    expect(document.documentElement.classList.contains('prism-streaming-leaving')).toBe(true);
    expect(compEl.classList.contains('is-streaming')).toBe(false);
    expect(compEl.classList.contains('is-leaving')).toBe(true);

    vi.advanceTimersByTime(STREAMING_LEAVE_MS);
    expect(document.documentElement.classList.contains('prism-streaming-leaving')).toBe(false);
    expect(compEl.classList.contains('is-leaving')).toBe(false);

    chrome.destroy();
    companion.destroy();
  });

  it('safely handles SonataAudioEngine and AmbientStageController in jsdom', () => {
    const audio = new SonataAudioEngine();
    expect(audio.isEnabled()).toBe(false);
    expect(() => audio.playKey(0)).not.toThrow();
    expect(() => audio.playSoftTick()).not.toThrow();
    audio.setEnabled(true);
    expect(audio.isEnabled()).toBe(true);
    expect(() => audio.playKey(2, true)).not.toThrow();
    expect(() => audio.playChord(true)).not.toThrow();

    const stage = new AmbientStageController();
    stage.mount(document.body);
    const stageEl = document.body.querySelector<HTMLElement>('.prism-ambient-stage');
    expect(stageEl).not.toBeNull();
    stage.setState(false, 'vivid');
    expect(stageEl?.dataset['intensity']).toBe('off');
    stage.destroy();
    expect(document.body.querySelector('.prism-ambient-stage')).toBeNull();

    const onOpenAtelier = vi.fn();
    const companion = new KimiCompanionStage(audio, onOpenAtelier);
    companion.mount(document.body);
    const compEl = document.body.querySelector<HTMLElement>('.prism-companion');
    expect(compEl).not.toBeNull();
    companion.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, companionMode: 'full' }, 'nocturne');
    expect(compEl?.hidden).toBe(false);
    compEl?.querySelector<HTMLButtonElement>('.prism-companion-btn')?.click();
    const bubble = compEl?.querySelector<HTMLElement>('.prism-companion-bubble');
    expect(bubble?.hidden).toBe(false);
    expect((bubble?.textContent ?? '').length).toBeGreaterThan(0);
    companion.notifyStreaming();
    expect(compEl?.classList.contains('is-streaming')).toBe(true);
    companion.clearStreaming();
    expect(compEl?.classList.contains('is-streaming')).toBe(false);
    companion.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, companionMode: 'welcome-only' }, 'nocturne');
    expect(compEl?.hidden).toBe(true);
    companion.destroy();
    expect(document.body.querySelector('.prism-companion')).toBeNull();
  });
});

describe('Prism Sonata CSS craft & hygiene', () => {
  const css = readFileSync(themeCssPath, 'utf-8');

  it('defines both Nocturne and Moonlight layers with higher specificity than upstream defaults', () => {
    expect(css).toContain('html:root[data-prism-theme="nocturne"]');
    expect(css).toContain('html:root[data-prism-theme="moonlight"]');
    expect(css).toContain('@property --prism-angle');
    expect(css).toContain('.prism-piano-rhythm');
    expect(css).toContain('.prism-atelier');
    expect(css).toContain('prefers-reduced-motion: reduce');
  });

  it('scopes titlebar chrome strictly to header.custom-titlebar and animates rainbow feedback smoothly', () => {
    expect(css).toContain('header.custom-titlebar');
    expect(css).not.toMatch(/html\[data-prism-theme="nocturne"\]\s+\.custom-titlebar\b/);
    expect(css).toContain('header.custom-titlebar::after');
    expect(css).toContain('.composer-card::after');
    expect(css).toContain('prism-streaming-leaving');
    expect(css).toContain('animation-play-state: paused');
  });

  it('never embeds raw user image paths or banned high-saturation colors', () => {
    expect(css).not.toMatch(/zipzippipe|Pictures/i);
    expect(css).not.toMatch(/#ff3849|#ff9500|#16c456/i);
  });
});
