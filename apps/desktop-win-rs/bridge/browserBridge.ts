import type { BrowserBridge } from '../../desktop/src/main/ipc/bridge/browserBridge';
import { EMPTY_BROWSER_STATE, type BrowserState } from '../../desktop/src/shared/browser';
import type { BrowserDataSnapshot } from '../../desktop/src/shared/browser-data';
import type { BrowserSiteInfo } from '../../desktop/src/shared/browser-sites';
import { invokeTauri, invokeTauriFireAndForget, listenTauriEvent } from './tauriRuntime';

function defaultSite(origin: string): BrowserSiteInfo {
  return {
    origin,
    permissions: {},
    autoplay: 'default',
    sound: 'default',
  } as unknown as BrowserSiteInfo;
}

const DEFAULT_BROWSER_DATA = {
  preferences: {
    allowLocalPages: false,
    agentDownloadDirectory: null,
    agentDownloadsAccess: 'prompt',
  },
  historyCount: 0,
  downloadCount: 0,
  siteCount: 0,
} as unknown as BrowserDataSnapshot;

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
      invokeTauri<BrowserState>('browser_get_state', { browserId }, { ...EMPTY_BROWSER_STATE }),
    browserForward: (browserId) =>
      invokeTauri<BrowserState>('browser_get_state', { browserId }, { ...EMPTY_BROWSER_STATE }),
    browserReload: (browserId) =>
      invokeTauri<BrowserState>('browser_get_state', { browserId }, { ...EMPTY_BROWSER_STATE }),
    browserFind: async () => {},
    browserStopFind: async () => {},
    browserPrint: async () => false,
    browserZoom: (browserId) =>
      invokeTauri<BrowserState>('browser_get_state', { browserId }, { ...EMPTY_BROWSER_STATE }),
    browserToggleDeviceMode: (browserId) =>
      invokeTauri<BrowserState>('browser_get_state', { browserId }, { ...EMPTY_BROWSER_STATE }),
    browserSetDeviceMode: (browserId) =>
      invokeTauri<BrowserState>('browser_get_state', { browserId }, { ...EMPTY_BROWSER_STATE }),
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
    browserFocusChrome: async () => {},
    browserGetSites: () => invokeTauri<BrowserSiteInfo[]>('browser_get_sites', undefined, []),
    browserGetSite: (url) =>
      invokeTauri<BrowserSiteInfo>('browser_get_site', { origin: url }, defaultSite(url)),
    browserGetPermissionRequests: async () => [],
    browserResolvePermissionRequest: async () => false,
    onBrowserPermissionRequests: (cb) => listenTauriEvent('kimi:browser-permission-requests', cb),
    browserGetPageDialogs: async () => [],
    browserAnswerPageDialog: async () => false,
    onBrowserPageDialogs: (cb) => listenTauriEvent('kimi:browser-page-dialogs', cb),
    browserSetSitePermission: (origin, permission, setting) =>
      invokeTauri<BrowserSiteInfo>(
        'browser_set_site_permission',
        { origin, permission, setting },
        defaultSite(origin),
      ),
    browserSetSiteAutoplay: (origin, setting) =>
      invokeTauri<BrowserSiteInfo>(
        'browser_set_site_autoplay',
        { origin, setting },
        defaultSite(origin),
      ),
    browserSetSiteSound: (origin, setting) =>
      invokeTauri<BrowserSiteInfo>(
        'browser_set_site_sound',
        { origin, setting },
        defaultSite(origin),
      ),
    browserClearSiteData: (origin) =>
      invokeTauri<BrowserSiteInfo>('browser_clear_site_data', { origin }, defaultSite(origin)),
    browserGetSystemPermissionStates: async () => [],
    browserOpenSystemPermissionSettings: async () => {},
    browserGetData: () =>
      invokeTauri<BrowserDataSnapshot>('browser_get_data', undefined, DEFAULT_BROWSER_DATA),
    browserUpdatePreferences: (patch) =>
      invokeTauri<BrowserDataSnapshot>(
        'browser_update_preferences',
        { patch },
        DEFAULT_BROWSER_DATA,
      ),
    browserChooseAgentDownloadDirectory: () =>
      invokeTauri<BrowserDataSnapshot>('browser_get_data', undefined, DEFAULT_BROWSER_DATA),
    browserCheckDownloadsAccess: () =>
      invokeTauri<BrowserDataSnapshot>('browser_get_data', undefined, DEFAULT_BROWSER_DATA),
    browserClearHistory: () =>
      invokeTauri<BrowserDataSnapshot>('browser_get_data', undefined, DEFAULT_BROWSER_DATA),
    browserClearDownloads: () =>
      invokeTauri<BrowserDataSnapshot>('browser_clear_downloads', undefined, DEFAULT_BROWSER_DATA),
    browserOpenDownload: async () => false,
    browserGetDownloads: () => invokeTauri('browser_get_downloads', undefined, []),
    browserRemoveDownload: (id) => invokeTauri<boolean>('browser_remove_download', { id }, false),
    browserWatchDownloads: () => {},
    onBrowserDownloads: (cb) => listenTauriEvent('kimi:browser-downloads', cb),
    browserClearData: (browserId) =>
      invokeTauri<BrowserState>('browser_get_state', { browserId }, { ...EMPTY_BROWSER_STATE }),
    browserSetBounds: () => {},
    browserSetOccluded: async () => {},
    browserSetFocusEmulation: (browserId) =>
      invokeTauri<BrowserState>('browser_get_state', { browserId }, { ...EMPTY_BROWSER_STATE }),
    browserSetControls: () => {},
    onBrowserControlOwnership: (cb) => listenTauriEvent('kimi:browser-control-ownership', cb),
    browserSetVisible: () => {},
    browserGetSessions: () => invokeTauri('browser_get_sessions', undefined, []),
    browserSaveSessions: async (sessions) => {
      await invokeTauri<void>('browser_save_sessions', { sessions }, undefined);
    },
    browserSuspend: () => {},
    browserClose: (browserId) => invokeTauriFireAndForget('browser_close', { browserId }),
    browserClone: (sourceId, targetId) =>
      invokeTauri<BrowserState>(
        'browser_clone',
        { sourceId, targetId },
        { ...EMPTY_BROWSER_STATE },
      ),
    browserTabCommand: async (request) =>
      invokeTauri<BrowserState>(
        'browser_get_state',
        { browserId: request.browserId },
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
  };
}
