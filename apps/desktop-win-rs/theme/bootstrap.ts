import {
  DEFAULT_PRISM_THEME_CONFIG,
  installKimiDesktopBridge,
  type PrismThemeConfig,
  type PrismThemePatch,
} from '../bridge';
import { AmbientStageController } from './ambientStage';
import { PrismAtelierPanel } from './atelierPanel';
import { KimiCompanionStage } from './companionStage';
import { SonataAudioEngine } from './sonataAudio';
import { TitlebarChromeController } from './titlebarChrome';
import './prism-sonata.css';

const STORAGE_KEY = 'kimi-winrs.prism-theme.v1';

export type ResolvedPrismTheme = 'nocturne' | 'moonlight' | 'classic';

export function resolveEffectiveTheme(
  config: PrismThemeConfig,
  colorScheme: string | undefined,
  prefersDark: boolean,
): ResolvedPrismTheme {
  if (config.variant === 'classic') return 'classic';
  if (config.variant === 'nocturne') return 'nocturne';
  if (config.variant === 'moonlight') return 'moonlight';
  if (colorScheme === 'light') return 'moonlight';
  if (colorScheme === 'dark') return 'nocturne';
  return prefersDark ? 'nocturne' : 'moonlight';
}

function readCachedConfig(): PrismThemeConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return { ...DEFAULT_PRISM_THEME_CONFIG };
    const parsed = JSON.parse(raw) as Partial<PrismThemeConfig>;
    return {
      ...DEFAULT_PRISM_THEME_CONFIG,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_PRISM_THEME_CONFIG };
  }
}

function writeCachedConfig(config: PrismThemeConfig): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {}
}

export function applyPrismThemeToDocument(
  doc: Document,
  config: PrismThemeConfig,
  prefersDark: boolean,
): ResolvedPrismTheme {
  const root = doc.documentElement;
  const resolved = resolveEffectiveTheme(config, root.dataset['colorScheme'], prefersDark);
  root.dataset['prismTheme'] = resolved;
  root.dataset['prismRefraction'] = config.prismRefraction && resolved !== 'classic' ? 'on' : 'off';
  root.dataset['prismAmbient'] = resolved === 'classic' ? 'off' : config.ambientIntensity;
  root.dataset['prismCompanion'] = resolved === 'classic' ? 'off' : config.companionMode;
  root.dataset['prismBackdrop'] = config.backdrop;
  root.style.setProperty('--prism-glass-opacity', config.glassOpacity.toFixed(2));
  return resolved;
}

function bootPrismSonata(): void {
  const { prism } = installKimiDesktopBridge();
  const audio = new SonataAudioEngine();
  const ambient = new AmbientStageController();

  let currentConfig = readCachedConfig();
  const darkMedia =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  const isPrefersDark = (): boolean => darkMedia?.matches ?? true;

  let atelier: PrismAtelierPanel | null = null;
  let chrome: TitlebarChromeController | null = null;
  let companion: KimiCompanionStage | null = null;

  const syncAll = (next: PrismThemeConfig): void => {
    currentConfig = next;
    writeCachedConfig(next);
    const resolved = applyPrismThemeToDocument(document, next, isPrefersDark());
    audio.setEnabled(next.sonataAudio);
    ambient.setState(resolved !== 'classic', next.ambientIntensity);
    atelier?.updateConfig(next);
    chrome?.applyConfig(next);
    companion?.applyConfig(next, resolved);
  };

  const applyPatch = (patch: PrismThemePatch): void => {
    const optimistic: PrismThemeConfig = {
      ...currentConfig,
      ...patch,
    };
    syncAll(optimistic);
    void prism.updateThemeConfig(patch).then((saved) => {
      syncAll(saved);
    });
  };

  applyPrismThemeToDocument(document, currentConfig, isPrefersDark());

  const mountInteractiveUi = (): void => {
    if (document.body === null) return;
    ambient.mount(document.body);
    atelier = new PrismAtelierPanel(currentConfig, {
      onPatch: applyPatch,
      audio,
    });
    atelier.mount(document.body);
    chrome = new TitlebarChromeController(prism, audio, () => atelier?.toggle());
    chrome.mount(document.body);
    companion = new KimiCompanionStage(audio, () => atelier?.toggle());
    companion.mount(document.body);
    syncAll(currentConfig);

    const schemeObserver = new MutationObserver(() => {
      syncAll(currentConfig);
    });
    schemeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-scheme'],
    });

    darkMedia?.addEventListener('change', () => {
      syncAll(currentConfig);
    });

    let lastPulseAt = 0;
    const streamObserver = new MutationObserver((mutations) => {
      if (
        !currentConfig.pianoRhythm &&
        !currentConfig.prismRefraction &&
        currentConfig.companionMode !== 'full'
      ) {
        return;
      }
      const now = Date.now();
      if (now - lastPulseAt < 260) return;
      for (const m of mutations) {
        const el = m.target instanceof HTMLElement ? m.target : m.target.parentElement;
        if (el?.closest('.a-msg, .think.streaming, .working-indicator') !== null) {
          lastPulseAt = now;
          companion?.notifyStreaming();
          chrome?.pulseRhythmKey(() => companion?.clearStreaming());
          break;
        }
      }
    });
    streamObserver.observe(document.body, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountInteractiveUi, { once: true });
  } else {
    mountInteractiveUi();
  }

  void prism.getThemeConfig().then((persisted) => {
    syncAll(persisted);
  });
  prism.onThemeUpdated((updated) => {
    syncAll(updated);
  });
  prism.onToggleAtelier(() => {
    atelier?.toggle();
  });
}

const isTestRuntime = typeof process !== 'undefined' && process.env?.['VITEST'] === 'true';

if (!isTestRuntime && typeof window !== 'undefined' && typeof document !== 'undefined') {
  bootPrismSonata();
}
