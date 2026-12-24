import {
  DEFAULT_PRISM_THEME_CONFIG,
  installKimiDesktopBridge,
  type PrismThemeConfig,
  type PrismThemePatch,
  type ThemePackBundle,
} from '../bridge';
import { AmbientStageController } from './ambientStage';
import { PrismAtelierPanel } from './atelierPanel';
import {
  ACTIVE_SESSION_EVENT,
  BACKEND_FRAME_EVENT,
  BackendCompanionStateMachine,
  TASK_COMPLETE_HOLD_MS,
  type CompanionBackendSnapshot,
} from './backendStateTracker';
import { KimiCompanionStage } from './companionStage';
import { SonataAudioEngine } from './sonataAudio';
import { ThemePackRuntime } from './themePackRuntime';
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
  const packRuntime = new ThemePackRuntime();

  let currentConfig = readCachedConfig();
  let currentBundle: ThemePackBundle | null = null;
  const darkMedia =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  const isPrefersDark = (): boolean => darkMedia?.matches ?? true;

  let atelier: PrismAtelierPanel | null = null;
  let chrome: TitlebarChromeController | null = null;
  let companion: KimiCompanionStage | null = null;
  let backendMachine: BackendCompanionStateMachine | null = null;
  let completionTimer: number | null = null;

  const hasBackendState = (): boolean => backendMachine?.hasObservedFrames() ?? false;

  const applyCompanionSnapshot = (snapshot: CompanionBackendSnapshot): void => {
    companion?.setBackendState(snapshot.state, snapshot.detail);
    if (completionTimer !== null) {
      window.clearTimeout(completionTimer);
      completionTimer = null;
    }
    if (snapshot.state === 'task-complete') {
      completionTimer = window.setTimeout(() => {
        completionTimer = null;
        backendMachine?.expireComplete();
      }, TASK_COMPLETE_HOLD_MS);
    }
  };

  const notifyCompanionStreaming = (): void => {
    if (currentConfig.companionMode !== 'full' || hasBackendState()) return;
    companion?.notifyStreaming();
  };

  const clearCompanionStreaming = (): void => {
    if (hasBackendState()) return;
    companion?.clearStreaming();
  };

  backendMachine = new BackendCompanionStateMachine();
  backendMachine.subscribe(applyCompanionSnapshot);
  window.addEventListener(BACKEND_FRAME_EVENT, (event) => {
    backendMachine?.consume((event as CustomEvent<unknown>).detail);
  });
  window.addEventListener(ACTIVE_SESSION_EVENT, (event) => {
    const detail = (event as CustomEvent<{ sessionId?: unknown }>).detail;
    if (typeof detail?.sessionId === 'string') {
      backendMachine?.onSessionChanged(detail.sessionId);
    }
  });

  const applyPackBundle = (bundle: ThemePackBundle | null, announceReload = false): void => {
    currentBundle = bundle;
    const resolved = resolveEffectiveTheme(
      currentConfig,
      document.documentElement.dataset['colorScheme'],
      isPrefersDark(),
    );
    packRuntime.apply(document, bundle, resolved);
    const overrides = packRuntime.assetOverrides;
    atelier?.applyAssets(overrides);
    chrome?.applyAssets(overrides);
    companion?.applyAssets(overrides);
    if (announceReload && bundle !== null) {
      atelier?.showNotice(`检测到变更，已热重载主题包「${bundle.summary.name}」`);
    }
  };

  const syncAll = (next: PrismThemeConfig): void => {
    const packChanged = next.activePackId !== currentConfig.activePackId;
    currentConfig = next;
    writeCachedConfig(next);
    const resolved = applyPrismThemeToDocument(document, next, isPrefersDark());
    audio.setEnabled(next.sonataAudio);
    ambient.setState(resolved !== 'classic', next.ambientIntensity);
    atelier?.updateConfig(next);
    chrome?.applyConfig(next);
    companion?.applyConfig(next, resolved);
    packRuntime.apply(document, currentBundle, resolved);
    if (packChanged) {
      void prism.loadThemePackBundle(next.activePackId).then((bundle) => {
        applyPackBundle(bundle, false);
      });
    }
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
      onOpenChange: (open) => {
        void prism.setBrowserGlobalOccluded(open);
      },
      onSelectPack: async (packId) => {
        applyPatch({ activePackId: packId });
        const bundle = await prism.loadThemePackBundle(packId);
        applyPackBundle(bundle, false);
      },
      onImportPack: async () => {
        try {
          const res = await prism.importThemePack();
          if (res.canceled) return null;
          const packs = await prism.listThemePacks();
          atelier?.updatePacks(packs);
          if (res.config) syncAll(res.config);
          if (res.bundle) applyPackBundle(res.bundle, false);
          return res.pack ? `已导入并热加载主题包「${res.pack.name}」` : '主题包已导入';
        } catch (err) {
          return `导入失败：${err instanceof Error ? err.message : String(err)}`;
        }
      },
      onExportPack: async (packId) => {
        try {
          const res = await prism.exportThemePack(packId);
          if (res.canceled) return null;
          return res.path ? `已导出主题包到 ${res.path}` : '主题包已导出';
        } catch (err) {
          return `导出失败：${err instanceof Error ? err.message : String(err)}`;
        }
      },
      onDeletePack: async (packId) => {
        try {
          const ok = await prism.deleteThemePack(packId);
          if (!ok) return null;
          const packs = await prism.listThemePacks();
          atelier?.updatePacks(packs);
          return '已删除自定义主题包';
        } catch (err) {
          return `删除失败：${err instanceof Error ? err.message : String(err)}`;
        }
      },
      onOpenPacksDir: async () => {
        await prism.openThemePacksDir();
      },
      onReloadPack: async () => {
        const [packs, bundle] = await Promise.all([
          prism.listThemePacks(),
          prism.loadThemePackBundle(currentConfig.activePackId),
        ]);
        atelier?.updatePacks(packs);
        applyPackBundle(bundle, false);
        return `已重新加载主题包「${bundle.summary.name}」`;
      },
    });
    atelier.mount(document.body);
    chrome = new TitlebarChromeController(prism, audio, () => atelier?.toggle());
    chrome.mount(document.body);
    companion = new KimiCompanionStage(audio, () => atelier?.toggle(), () => backendMachine?.dismiss());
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
        notifyCompanionStreaming();
        chrome?.setRunningState(true, clearCompanionStreaming);
      } else {
        chrome?.setRunningState(false, clearCompanionStreaming);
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
        notifyCompanionStreaming();
        chrome?.setRunningState(true, clearCompanionStreaming);
        chrome?.lightRhythmKey();
      } else if (sawDirectStreamingMutation) {
        lastPulseAt = now;
        notifyCompanionStreaming();
        chrome?.pulseRhythmKey(clearCompanionStreaming);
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
    void prism.loadThemePackBundle(persisted.activePackId).then((bundle) => {
      applyPackBundle(bundle, false);
    });
  });
  void prism.listThemePacks().then((packs) => {
    atelier?.updatePacks(packs);
  });
  prism.onThemeUpdated((updated) => {
    syncAll(updated);
  });
  prism.onThemePacksChanged((packs) => {
    atelier?.updatePacks(packs);
  });
  prism.onThemePackReloaded((bundle) => {
    applyPackBundle(bundle, true);
  });
  prism.onToggleAtelier(() => {
    atelier?.toggle();
  });
}

const isTestRuntime = typeof process !== 'undefined' && process.env?.['VITEST'] === 'true';

if (!isTestRuntime && typeof window !== 'undefined' && typeof document !== 'undefined') {
  bootPrismSonata();
}
