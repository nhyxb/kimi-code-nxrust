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
import { hasActiveRunInDocument, TitlebarChromeController } from './titlebarChrome';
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

    const isPrismOwnedNode = (node: Node): boolean => {
      const el = node instanceof Element ? node : node.parentElement;
      return (
        el !== null &&
        el.closest('.prism-win-chrome, .prism-companion, .prism-atelier, .prism-ambient-stage') !== null
      );
    };

    const syncRunningFromDom = (): boolean => {
      const running = hasActiveRunInDocument(document);
      if (running) {
        if (currentConfig.companionMode === 'full') {
          companion?.notifyStreaming();
        }
        chrome?.setRunningState(true, () => companion?.clearStreaming());
      } else {
        chrome?.setRunningState(false, () => companion?.clearStreaming());
      }
      return running;
    };

    let lastPulseAt = 0;
    let syncTimer: number | null = null;
    const scheduleRunSync = (): void => {
      if (syncTimer !== null) return;
      syncTimer = window.setTimeout(() => {
        syncTimer = null;
        syncRunningFromDom();
      }, 60);
    };

    const streamObserver = new MutationObserver((mutations) => {
      if (
        !currentConfig.pianoRhythm &&
        !currentConfig.prismRefraction &&
        currentConfig.companionMode !== 'full'
      ) {
        return;
      }

      let sawAppMutation = false;
      let sawOutputMutation = false;
      let sawDirectStreamingMutation = false;

      for (const m of mutations) {
        if (isPrismOwnedNode(m.target)) continue;
        sawAppMutation = true;
        const el = m.target instanceof Element ? m.target : m.target.parentElement;
        if (el === null) continue;
        if (el.closest('.think.streaming, .working-indicator:not(.idle)') !== null) {
          sawOutputMutation = true;
          sawDirectStreamingMutation = true;
          break;
        }
        if (
          (m.type === 'characterData' || m.addedNodes.length > 0) &&
          el.closest('.a-msg') !== null
        ) {
          sawOutputMutation = true;
        }
      }

      if (!sawAppMutation) return;
      scheduleRunSync();

      const now = Date.now();
      if (!sawOutputMutation || now - lastPulseAt < 260) return;

      if (hasActiveRunInDocument(document)) {
        lastPulseAt = now;
        if (currentConfig.companionMode === 'full') {
          companion?.notifyStreaming();
        }
        chrome?.setRunningState(true, () => companion?.clearStreaming());
        chrome?.lightRhythmKey();
      } else if (sawDirectStreamingMutation) {
        lastPulseAt = now;
        if (currentConfig.companionMode === 'full') {
          companion?.notifyStreaming();
        }
        chrome?.pulseRhythmKey(() => companion?.clearStreaming());
      }
    });
    streamObserver.observe(document.body, {
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class'],
      subtree: true,
    });
    syncRunningFromDom();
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
