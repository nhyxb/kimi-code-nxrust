import type { KimiDesktopApi } from '../../desktop/src/main/ipc/preload';
import { createBrowserBridge } from './browserBridge';
import { createPrismBridge, type PrismDesktopExtension } from './prismBridge';
import { createReleaseBridge } from './releaseBridge';
import { createSystemBridge } from './systemBridge';
import { createWindowBridge } from './windowBridge';

export type { KimiDesktopApi };
export type {
  AmbientIntensity,
  CompanionMode,
  PrismDesktopExtension,
  PrismThemeConfig,
  PrismThemePatch,
  PrismVariant,
  RuntimeConfigSnapshot,
  ThemePackBundle,
  ThemePackDwmBorder,
  ThemePackExportResult,
  ThemePackImportResult,
  ThemePackSummary,
  ThemePackTokens,
  WindowControlAction,
  WindowsBackdrop,
  WslDistroInfo,
  WslDistrosSnapshot,
} from './prismBridge';
export {
  BUILTIN_THEME_PACK_ID,
  DEFAULT_BUILTIN_PACK_BUNDLE,
  DEFAULT_BUILTIN_PACK_SUMMARY,
  DEFAULT_PRISM_THEME_CONFIG,
} from './prismBridge';
export { setTauriRuntimeForTest, type TauriRuntime } from './tauriRuntime';

export function createKimiDesktopBridge(): KimiDesktopApi {
  return {
    ...createWindowBridge(),
    ...createReleaseBridge(),
    ...createSystemBridge(),
    ...createBrowserBridge(),
  };
}

interface HostWindow {
  kimiDesktop?: KimiDesktopApi;
  kimiPrism?: PrismDesktopExtension;
}

export function installKimiDesktopBridge(): {
  desktop: KimiDesktopApi;
  prism: PrismDesktopExtension;
} {
  const host = globalThis as unknown as HostWindow;
  const desktop = host.kimiDesktop ?? createKimiDesktopBridge();
  const prism = host.kimiPrism ?? createPrismBridge();
  host.kimiDesktop = desktop;
  host.kimiPrism = prism;
  return { desktop, prism };
}
