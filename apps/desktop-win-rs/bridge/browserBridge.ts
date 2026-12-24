import type { BrowserBridge } from '../../desktop/src/main/ipc/bridge/browserBridge';
import { EMPTY_BROWSER_STATE, type BrowserState } from '../../desktop/src/shared/browser';
import { isBrowserAutoplay } from '../../desktop/src/shared/browser-autoplay';
import {
  isBrowserDataSnapshot,
  type BrowserDataSnapshot,
  type BrowserPreferences,
} from '../../desktop/src/shared/browser-data';
import { isBrowserSearchEngine } from '../../desktop/src/shared/browser-search';
import {
  asBrowserSiteInfo,
  browserSiteOrigin,
  type BrowserSiteInfo,
} from '../../desktop/src/shared/browser-sites';
import { isBrowserSound } from '../../desktop/src/shared/browser-sound';
import {
  browserUserAgentSavedPresetsFrom,
  isBrowserCustomUserAgent,
} from '../../desktop/src/shared/browser-user-agent';
import { invokeTauri, invokeTauriFireAndForget, listenTauriEvent } from './tauriRuntime';

export const DEFAULT_BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';

export const DEFAULT_BROWSER_PREFERENCES: BrowserPreferences = {
  agentControl: true,
  subagentControl: false,
  agentLocalFiles: false,
  searchEngine: 'google',
  autoplay: 'block',
  sound: 'muted',
  askWhereToSave: true,
  defaultZoomFactor: 1,
  customUserAgent: null,
  userAgentPresets: [],
};

export function createDefaultBrowserData(): BrowserDataSnapshot {
  return {
    history: [],
    preferences: {
      ...DEFAULT_BROWSER_PREFERENCES,
      userAgentPresets: [],
    },
    defaultUserAgent: DEFAULT_BROWSER_USER_AGENT,
  };
}

function defaultSite(urlOrOrigin: string): BrowserSiteInfo {
  const origin = browserSiteOrigin(urlOrOrigin) ?? urlOrOrigin;
  return {
    origin,
    lastVisitedAt: 0,
    permissions: {},
    autoplay: 'default',
    sound: 'default',
    cookieCount: 0,
  };
}

function normalizeBrowserDataSnapshot(candidate: unknown): BrowserDataSnapshot {
  if (isBrowserDataSnapshot(candidate)) return candidate;
  const fallback = createDefaultBrowserData();
  if (candidate === null || typeof candidate !== 'object') return fallback;
  const record = candidate as Record<string, unknown>;
  const rawPrefs =
    record['preferences'] !== null && typeof record['preferences'] === 'object'
      ? (record['preferences'] as Record<string, unknown>)
      : {};
  const rawZoom = rawPrefs['defaultZoomFactor'];
  const rawDir = rawPrefs['agentDownloadDirectory'];
  const rawLimit = rawPrefs['agentDownloadLimitBytes'];
  const preferences: BrowserPreferences = {
    agentControl:
      typeof rawPrefs['agentControl'] === 'boolean'
        ? rawPrefs['agentControl']
        : fallback.preferences.agentControl,
    subagentControl:
      typeof rawPrefs['subagentControl'] === 'boolean'
        ? rawPrefs['subagentControl']
        : fallback.preferences.subagentControl,
    agentLocalFiles:
      typeof rawPrefs['agentLocalFiles'] === 'boolean'
        ? rawPrefs['agentLocalFiles']
        : fallback.preferences.agentLocalFiles,
    searchEngine: isBrowserSearchEngine(rawPrefs['searchEngine'])
      ? rawPrefs['searchEngine']
      : fallback.preferences.searchEngine,
    autoplay: isBrowserAutoplay(rawPrefs['autoplay'])
      ? rawPrefs['autoplay']
      : fallback.preferences.autoplay,
    sound: isBrowserSound(rawPrefs['sound']) ? rawPrefs['sound'] : fallback.preferences.sound,
    askWhereToSave:
      typeof rawPrefs['askWhereToSave'] === 'boolean'
        ? rawPrefs['askWhereToSave']
        : fallback.preferences.askWhereToSave,
    defaultZoomFactor:
      typeof rawZoom === 'number' && Number.isFinite(rawZoom) && rawZoom >= 0.5 && rawZoom <= 2
        ? rawZoom
        : fallback.preferences.defaultZoomFactor,
    customUserAgent: isBrowserCustomUserAgent(rawPrefs['customUserAgent'])
      ? rawPrefs['customUserAgent']
      : null,
    userAgentPresets: browserUserAgentSavedPresetsFrom(rawPrefs['userAgentPresets']),
    ...(typeof rawDir === 'string' && rawDir.length > 0 && rawDir.length <= 4096
      ? { agentDownloadDirectory: rawDir }
      : {}),
    ...(rawLimit === null ||
    (typeof rawLimit === 'number' && Number.isSafeInteger(rawLimit) && rawLimit >= 1)
      ? { agentDownloadLimitBytes: rawLimit }
      : {}),
  };
  const merged: Record<string, unknown> = {
    history: Array.isArray(record['history']) ? record['history'] : fallback.history,
    defaultUserAgent:
      typeof record['defaultUserAgent'] === 'string' && record['defaultUserAgent'].length > 0
        ? record['defaultUserAgent']
        : fallback.defaultUserAgent,
    preferences,
    ...(record['agentDownloads'] !== undefined ? { agentDownloads: record['agentDownloads'] } : {}),
  };
  return isBrowserDataSnapshot(merged) ? merged : fallback;
}

function normalizeSiteInfo(urlOrOrigin: string, candidate: unknown): BrowserSiteInfo {
  const valid = asBrowserSiteInfo(candidate);
  if (valid !== null) return valid;
  const fallback = defaultSite(urlOrOrigin);
  if (candidate === null || typeof candidate !== 'object') return fallback;
  const record = candidate as Record<string, unknown>;
  const merged = {
    ...fallback,
    ...record,
    origin: typeof record['origin'] === 'string' ? record['origin'] : fallback.origin,
    lastVisitedAt: typeof record['lastVisitedAt'] === 'number' ? record['lastVisitedAt'] : 0,
    cookieCount:
      typeof record['cookieCount'] === 'number' && Number.isInteger(record['cookieCount']) && record['cookieCount'] >= 0
        ? record['cookieCount']
        : 0,
    permissions:
      record['permissions'] !== null && typeof record['permissions'] === 'object'
        ? record['permissions']
        : {},
  };
  return asBrowserSiteInfo(merged) ?? fallback;
}

export function createBrowserBridge(): BrowserBridge {
  return {
    browserOverlaySupported: false,
    getBrowserState: (browserId) =>
      invokeTauri<BrowserState>('browser_get_state', { browserId }, { ...EMPTY_BROWSER_STATE }),
    browserNavigate: (browserId, address) =>
      invokeTauri<BrowserState>(
        'browser_navigate',
        { browserId, address },
        { ...EMPTY_BROWSER_STATE },
      ),
    browserOpenLocalFile: async (_browserId, target) => {
      await invokeTauri<void>('open_in_app_cmd', { appId: 'explorer', path: target }, undefined);
    },
    browserLocalPagesAllowed: async () => false,
    browserBack: (browserId) =>
      invokeTauri<BrowserState>('browser_back', { browserId }, { ...EMPTY_BROWSER_STATE }),
    browserForward: (browserId) =>
      invokeTauri<BrowserState>('browser_forward', { browserId }, { ...EMPTY_BROWSER_STATE }),
    browserReload: (browserId) =>
      invokeTauri<BrowserState>('browser_reload', { browserId }, { ...EMPTY_BROWSER_STATE }),
    browserFind: async (browserId, text, options) => {
      await invokeTauri<void>(
        'browser_find',
        {
          browserId,
          text,
          forward: options?.forward ?? true,
          findNext: options?.findNext ?? false,
        },
        undefined,
      );
    },
    browserStopFind: async (browserId) => {
      await invokeTauri<void>('browser_stop_find', { browserId }, undefined);
    },
    browserPrint: (browserId) => invokeTauri<boolean>('browser_print', { browserId }, false),
    browserZoom: (browserId, action) =>
      invokeTauri<BrowserState>(
        'browser_zoom',
        { browserId, action },
        { ...EMPTY_BROWSER_STATE },
      ),
    browserToggleDeviceMode: (browserId) =>
      invokeTauri<BrowserState>(
        'browser_toggle_device_mode',
        { browserId },
        { ...EMPTY_BROWSER_STATE },
      ),
    browserSetDeviceMode: (browserId, request) =>
      invokeTauri<BrowserState>(
        'browser_set_device_mode',
        { browserId, request },
        { ...EMPTY_BROWSER_STATE },
      ),
    browserCaptureScreenshot: async () => false,
    browserPickAnnotation: async () => null,
    browserCancelAnnotationPick: () => {},
    browserCompleteAnnotationCapture: async () => {},
    browserCollectAnnotationAssets: async () => {},
    browserReadAnnotationAsset: async (assetId) => ({
      data: '',
      mimeType: 'image/png' as const,
      name: assetId,
      size: 0,
    }),
    browserReadReceipt: async () => null,
    browserDeleteReceipts: async () => {},
    browserCopyReceipts: async () => {},
    browserShowAnnotation: async () => ({ located: false }),
    browserHideAnnotation: () => {},
    browserFocusChrome: async () => {
      await invokeTauri<void>('browser_focus_chrome', undefined, undefined);
    },
    browserGetSites: async () => {
      const sites = await invokeTauri<unknown[]>('browser_get_sites', undefined, []);
      if (!Array.isArray(sites)) return [];
      return sites
        .map((entry) => {
          const origin =
            entry !== null && typeof entry === 'object' && typeof (entry as { origin?: unknown }).origin === 'string'
              ? (entry as { origin: string }).origin
              : '';
          return origin === '' ? null : normalizeSiteInfo(origin, entry);
        })
        .filter((site): site is BrowserSiteInfo => site !== null);
    },
    browserGetSite: (url) =>
      invokeTauri<unknown>('browser_get_site', { origin: url }, defaultSite(url)).then((raw) =>
        normalizeSiteInfo(url, raw),
      ),
    browserGetPermissionRequests: async () => [],
    browserResolvePermissionRequest: async () => false,
    onBrowserPermissionRequests: (cb) => listenTauriEvent('kimi:browser-permission-requests', cb),
    browserGetPageDialogs: async () => [],
    browserAnswerPageDialog: async () => false,
    onBrowserPageDialogs: (cb) => listenTauriEvent('kimi:browser-page-dialogs', cb),
    browserSetSitePermission: (origin, permission, setting) =>
      invokeTauri<unknown>(
        'browser_set_site_permission',
        { origin, permission, setting },
        defaultSite(origin),
      ).then((raw) => normalizeSiteInfo(origin, raw)),
    browserSetSiteAutoplay: (origin, setting) =>
      invokeTauri<unknown>(
        'browser_set_site_autoplay',
        { origin, setting },
        defaultSite(origin),
      ).then((raw) => normalizeSiteInfo(origin, raw)),
    browserSetSiteSound: (origin, setting) =>
      invokeTauri<unknown>('browser_set_site_sound', { origin, setting }, defaultSite(origin)).then(
        (raw) => normalizeSiteInfo(origin, raw),
      ),
    browserClearSiteData: (origin) =>
      invokeTauri<unknown>('browser_clear_site_data', { origin }, defaultSite(origin)).then(
        (raw) => normalizeSiteInfo(origin, raw),
      ),
    browserGetSystemPermissionStates: async () => [],
    browserOpenSystemPermissionSettings: async () => {},
    browserGetData: () =>
      invokeTauri<unknown>('browser_get_data', undefined, createDefaultBrowserData()).then(
        normalizeBrowserDataSnapshot,
      ),
    browserUpdatePreferences: (patch) =>
      invokeTauri<unknown>(
        'browser_update_preferences',
        { patch },
        createDefaultBrowserData(),
      ).then(normalizeBrowserDataSnapshot),
    browserChooseAgentDownloadDirectory: () =>
      invokeTauri<unknown>(
        'browser_choose_agent_download_directory',
        undefined,
        createDefaultBrowserData(),
      ).then(normalizeBrowserDataSnapshot),
    browserCheckDownloadsAccess: () =>
      invokeTauri<unknown>(
        'browser_check_downloads_access',
        undefined,
        createDefaultBrowserData(),
      ).then(normalizeBrowserDataSnapshot),
    browserClearHistory: () =>
      invokeTauri<unknown>('browser_clear_history', undefined, createDefaultBrowserData()).then(
        normalizeBrowserDataSnapshot,
      ),
    browserClearDownloads: () =>
      invokeTauri<unknown>('browser_clear_downloads', undefined, createDefaultBrowserData()).then(
        normalizeBrowserDataSnapshot,
      ),
    browserOpenDownload: async () => false,
    browserGetDownloads: () => invokeTauri('browser_get_downloads', undefined, []),
    browserRemoveDownload: (id) => invokeTauri<boolean>('browser_remove_download', { id }, false),
    browserWatchDownloads: () => {},
    onBrowserDownloads: (cb) => listenTauriEvent('kimi:browser-downloads', cb),
    browserClearData: (browserId) =>
      invokeTauri<BrowserState>('browser_clear_data', { browserId }, { ...EMPTY_BROWSER_STATE }),
    browserSetBounds: (browserId, bounds) => {
      invokeTauriFireAndForget('browser_set_bounds', { browserId, bounds });
    },
    browserSetOccluded: async (browserId, occluded, preserveFocus) => {
      await invokeTauri<void>(
        'browser_set_occluded',
        { browserId, occluded, preserveFocus: preserveFocus === true },
        undefined,
      );
    },
    browserSetFocusEmulation: (browserId, enabled) =>
      invokeTauri<BrowserState>(
        'browser_set_focus_emulation',
        { browserId, enabled },
        { ...EMPTY_BROWSER_STATE },
      ),
    browserSetControls: () => {},
    onBrowserControlOwnership: (cb) => listenTauriEvent('kimi:browser-control-ownership', cb),
    browserSetVisible: (browserId, visible) => {
      invokeTauriFireAndForget('browser_set_visible', { browserId, visible });
    },
    browserGetSessions: () => invokeTauri('browser_get_sessions', undefined, []),
    browserSaveSessions: async (sessions) => {
      await invokeTauri<void>('browser_save_sessions', { sessions }, undefined);
    },
    browserSuspend: (browserId) => {
      invokeTauriFireAndForget('browser_suspend', { browserId });
    },
    browserClose: (browserId) => invokeTauriFireAndForget('browser_close', { browserId }),
    browserClone: (sourceId, targetId) =>
      invokeTauri<BrowserState>(
        'browser_clone',
        { sourceId, targetId },
        { ...EMPTY_BROWSER_STATE },
      ),
    browserTabCommand: async (request) =>
      invokeTauri<BrowserState>(
        'browser_tab_command',
        { browserId: request.browserId, action: request.action },
        { ...EMPTY_BROWSER_STATE },
      ),
    onBrowserOpenLinkRequested: (cb) => listenTauriEvent('kimi:browser-open-link-requested', cb),
    onBrowserCloseRequested: (cb) => listenTauriEvent('kimi:browser-close-requested', cb),
    onBrowserAnnotationRequested: (cb) => listenTauriEvent('kimi:browser-annotation-requested', cb),
    onBrowserState: (cb) =>
      listenTauriEvent<{ browserId: string; state: BrowserState }>(
        'kimi:browser-state',
        (payload) => cb(payload.browserId, payload.state),
      ),
    onBrowserAutomationUiRequest: (cb) =>
      listenTauriEvent('kimi:browser-automation-ui-request', cb),
    browserAutomationUiRespond: () => {},
    browserOverlayOpenMenu: () => {},
    browserOverlayCloseMenu: () => {},
    onBrowserOverlayAction: (cb) => listenTauriEvent('kimi:browser-overlay-action', cb),
    onBrowserOverlayClosed: (cb) => listenTauriEvent('kimi:browser-overlay-closed', cb),
    browserOverlayOpenDialog: () => {},
    browserOverlayCloseDialog: () => {},
    browserOverlayDismissDialog: () => {},
    onBrowserOverlayDialogAction: (cb) =>
      listenTauriEvent('kimi:browser-overlay-dialog-action', cb),
    onBrowserOverlayDialogClosed: (cb) =>
      listenTauriEvent('kimi:browser-overlay-dialog-closed', cb),
    onBrowserOverlayHostConfirm: (cb) =>
      listenTauriEvent('kimi:browser-overlay-host-confirm', cb),
    browserOverlayResolveHostConfirm: () => {},
    browserToastSync: (payload) =>
      invokeTauriFireAndForget('browser_toast_sync', { payload }),
    onBrowserToastEvent: (cb) => listenTauriEvent('kimi:browser-toast-event', cb),
  };
}
