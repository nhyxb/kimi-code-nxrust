import { invokeTauri, listenTauriEvent } from './tauriRuntime';

export type PrismVariant = 'auto' | 'nocturne' | 'moonlight' | 'classic';
export type WindowsBackdrop = 'mica' | 'mica-alt' | 'acrylic' | 'solid';
export type AmbientIntensity = 'off' | 'subtle' | 'vivid';
export type CompanionMode = 'full' | 'welcome-only' | 'off';

export const BUILTIN_THEME_PACK_ID = 'prism-sonata';

export interface PrismThemeConfig {
  activePackId: string;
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

export interface ThemePackDwmBorder {
  dark?: [number, number, number];
  light?: [number, number, number];
}

export interface ThemePackSummary {
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  source: string;
  dirPath?: string | null;
  updatedAtMs: number;
  dwmBorder?: ThemePackDwmBorder | null;
  assetCount: number;
}

export interface ThemePackTokens {
  dark: Record<string, string>;
  light: Record<string, string>;
}

export interface ThemePackBundle {
  summary: ThemePackSummary;
  isBuiltinDefault: boolean;
  cssText: string;
  tokens: ThemePackTokens;
  assets: Record<string, string>;
  defaults?: PrismThemePatch | null;
  revision: string;
}

export interface ThemePackImportResult {
  canceled: boolean;
  pack?: ThemePackSummary;
  bundle?: ThemePackBundle;
  config?: PrismThemeConfig;
}

export interface ThemePackExportResult {
  canceled: boolean;
  path?: string;
  packId?: string;
}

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

export interface WslDistroInfo {
  name: string;
  state: string;
  version: number;
  isDefault: boolean;
}

export interface WslDistrosSnapshot {
  available: boolean;
  distros: WslDistroInfo[];
  error?: string;
}

export interface PrismDesktopExtension {
  getThemeConfig: () => Promise<PrismThemeConfig>;
  updateThemeConfig: (patch: PrismThemePatch) => Promise<PrismThemeConfig>;
  onThemeUpdated: (cb: (config: PrismThemeConfig) => void) => () => void;
  onToggleAtelier: (cb: () => void) => () => void;
  listThemePacks: () => Promise<ThemePackSummary[]>;
  loadThemePackBundle: (packId?: string) => Promise<ThemePackBundle>;
  importThemePack: (sourcePath?: string) => Promise<ThemePackImportResult>;
  exportThemePack: (packId?: string, targetPath?: string) => Promise<ThemePackExportResult>;
  deleteThemePack: (packId: string) => Promise<boolean>;
  openThemePacksDir: () => Promise<{ ok: boolean; error?: string }>;
  onThemePackReloaded: (cb: (bundle: ThemePackBundle) => void) => () => void;
  onThemePacksChanged: (cb: (packs: ThemePackSummary[]) => void) => () => void;
  windowControl: (action: WindowControlAction) => Promise<boolean>;
  getRuntimeConfig: () => Promise<RuntimeConfigSnapshot>;
  getDisableUpstreamTelemetry: () => Promise<boolean>;
  setDisableUpstreamTelemetry: (disabled: boolean) => Promise<boolean>;
  listWslDistros: () => Promise<WslDistrosSnapshot>;
  setBrowserGlobalOccluded: (occluded: boolean) => Promise<void>;
}

export const DEFAULT_PRISM_THEME_CONFIG: PrismThemeConfig = {
  activePackId: BUILTIN_THEME_PACK_ID,
  variant: 'auto',
  backdrop: 'mica',
  ambientIntensity: 'subtle',
  companionMode: 'full',
  prismRefraction: true,
  pianoRhythm: true,
  sonataAudio: false,
  glassOpacity: 0.86,
};

export const DEFAULT_BUILTIN_PACK_SUMMARY: ThemePackSummary = {
  id: BUILTIN_THEME_PACK_ID,
  name: 'Prism Sonata · 棱镜奏鸣曲',
  author: 'Kimi Code WinRS',
  version: '1.8.0',
  description: '午夜星蓝与月光瓷白双乐章、三棱镜光谱折射、钢琴键与 Kimi 娘五态陪伴主题包',
  source: 'builtin',
  dirPath: null,
  updatedAtMs: 0,
  dwmBorder: { dark: [92, 114, 186], light: [148, 168, 224] },
  assetCount: 10,
};

export const DEFAULT_BUILTIN_PACK_BUNDLE: ThemePackBundle = {
  summary: DEFAULT_BUILTIN_PACK_SUMMARY,
  isBuiltinDefault: true,
  cssText: '',
  tokens: { dark: {}, light: {} },
  assets: {},
  defaults: null,
  revision: 'builtin-1.8.0',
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
    listThemePacks: () =>
      invokeTauri<ThemePackSummary[]>('list_theme_packs', undefined, [
        { ...DEFAULT_BUILTIN_PACK_SUMMARY },
      ]),
    loadThemePackBundle: (packId) =>
      invokeTauri<ThemePackBundle>(
        'load_theme_pack_bundle',
        packId === undefined ? undefined : { packId },
        { ...DEFAULT_BUILTIN_PACK_BUNDLE },
      ),
    importThemePack: (sourcePath) =>
      invokeTauri<ThemePackImportResult>(
        'import_theme_pack',
        sourcePath === undefined ? undefined : { sourcePath },
        { canceled: true },
      ),
    exportThemePack: (packId, targetPath) =>
      invokeTauri<ThemePackExportResult>(
        'export_theme_pack',
        { packId, targetPath },
        { canceled: true },
      ),
    deleteThemePack: (packId) => invokeTauri<boolean>('delete_theme_pack', { packId }, false),
    openThemePacksDir: () =>
      invokeTauri<{ ok: boolean; error?: string }>('open_theme_packs_dir', undefined, {
        ok: false,
      }),
    onThemePackReloaded: (cb) =>
      listenTauriEvent<ThemePackBundle>('prism:theme-pack-reloaded', cb),
    onThemePacksChanged: (cb) =>
      listenTauriEvent<ThemePackSummary[]>('prism:theme-packs-changed', cb),
    windowControl: (action) => invokeTauri<boolean>('window_control', { action }, false),
    getRuntimeConfig: () =>
      invokeTauri<RuntimeConfigSnapshot>('get_runtime_config', undefined, {
        serverOrigin: null,
        serverToken: null,
        embeddedServer: true,
        appVersion: '1.8.0',
      }),
    getDisableUpstreamTelemetry: () =>
      invokeTauri<boolean>('get_disable_upstream_telemetry', undefined, false),
    setDisableUpstreamTelemetry: (disabled) =>
      invokeTauri<boolean>('set_disable_upstream_telemetry', { disabled }, disabled),
    listWslDistros: () =>
      invokeTauri<WslDistrosSnapshot>('list_wsl_distros', undefined, {
        available: false,
        distros: [],
      }),
    setBrowserGlobalOccluded: async (occluded) => {
      await invokeTauri<void>('browser_set_global_occluded', { occluded }, undefined);
    },
  };
}
