import { invokeTauri, listenTauriEvent } from './tauriRuntime';

export type PrismVariant = 'auto' | 'nocturne' | 'moonlight' | 'classic';
export type WindowsBackdrop = 'mica' | 'mica-alt' | 'acrylic' | 'solid';
export type AmbientIntensity = 'off' | 'subtle' | 'vivid';
export type CompanionMode = 'full' | 'welcome-only' | 'off';

export interface PrismThemeConfig {
  variant: PrismVariant;
  backdrop: WindowsBackdrop;
  ambientIntensity: AmbientIntensity;
  companionMode: CompanionMode;
  prismRefraction: boolean;
  pianoRhythm: boolean;
  sonataAudio: boolean;
  glassOpacity: number;
}

export type PrismThemePatch = Partial<PrismThemeConfig>;

export interface RuntimeConfigSnapshot {
  serverOrigin: string | null;
  serverToken: string | null;
  embeddedServer: boolean;
  appVersion: string;
}

export type WindowControlAction =
  | 'minimize'
  | 'maximize'
  | 'unmaximize'
  | 'toggle-maximize'
  | 'close'
  | 'start-dragging'
  | 'is-maximized';

export interface PrismDesktopExtension {
  getThemeConfig: () => Promise<PrismThemeConfig>;
  updateThemeConfig: (patch: PrismThemePatch) => Promise<PrismThemeConfig>;
  onThemeUpdated: (cb: (config: PrismThemeConfig) => void) => () => void;
  onToggleAtelier: (cb: () => void) => () => void;
  windowControl: (action: WindowControlAction) => Promise<boolean>;
  getRuntimeConfig: () => Promise<RuntimeConfigSnapshot>;
}

export const DEFAULT_PRISM_THEME_CONFIG: PrismThemeConfig = {
  variant: 'auto',
  backdrop: 'mica',
  ambientIntensity: 'subtle',
  companionMode: 'full',
  prismRefraction: true,
  pianoRhythm: true,
  sonataAudio: false,
  glassOpacity: 0.86,
};

export function createPrismBridge(): PrismDesktopExtension {
  return {
    getThemeConfig: () =>
      invokeTauri<PrismThemeConfig>('get_prism_theme', undefined, {
        ...DEFAULT_PRISM_THEME_CONFIG,
      }),
    updateThemeConfig: (patch) =>
      invokeTauri<PrismThemeConfig>('update_prism_theme', { patch }, {
        ...DEFAULT_PRISM_THEME_CONFIG,
        ...patch,
      }),
    onThemeUpdated: (cb) => listenTauriEvent<PrismThemeConfig>('prism:theme-updated', cb),
    onToggleAtelier: (cb) => listenTauriEvent<unknown>('prism:toggle-atelier', () => cb()),
    windowControl: (action) => invokeTauri<boolean>('window_control', { action }, false),
    getRuntimeConfig: () =>
      invokeTauri<RuntimeConfigSnapshot>('get_runtime_config', undefined, {
        serverOrigin: null,
        serverToken: null,
        embeddedServer: true,
        appVersion: '1.7.2',
      }),
  };
}
