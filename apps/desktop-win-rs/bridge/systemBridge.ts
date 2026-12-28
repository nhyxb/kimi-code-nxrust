import type {
  ScreenshotCaptureResult,
  SystemBridge,
} from '../../desktop/src/main/ipc/bridge/systemBridge';
import type { FeedbackDiagnosticsArchive } from '../../desktop/src/shared/feedback-diagnostics';
import type { PreventSleepState } from '../../desktop/src/shared/prevent-sleep';
import type { TerminalActivity } from '../../desktop/src/shared/terminal-activity';
import { invokeTauri, invokeTauriFireAndForget, listenTauriEvent } from './tauriRuntime';

const DEFAULT_SLEEP_STATE: PreventSleepState = {
  system: 'allow-sleep',
  lid: false,
  lidSupported: false,
};

interface RawScreenshotPayload {
  status: string;
  pngBytes?: number[];
  comment?: string;
  captureId?: string;
  reason?: string;
}

interface RawDiagnosticsPayload {
  bytes: number[];
  filename: string;
  mimeType: string;
  size: number;
}

function normalizeScreenshot(raw: RawScreenshotPayload | null | undefined): ScreenshotCaptureResult {
  if (raw === null || raw === undefined || typeof raw !== 'object') {
    return { status: 'error', reason: 'invalid screenshot payload' };
  }
  if (raw.status === 'ok' && Array.isArray(raw.pngBytes)) {
    return {
      status: 'ok',
      pngBytes: new Uint8Array(raw.pngBytes),
      comment: typeof raw.comment === 'string' ? raw.comment : '',
      captureId: typeof raw.captureId === 'string' ? raw.captureId : '',
    };
  }
  if (raw.status === 'completed' || raw.status === 'cancelled' || raw.status === 'denied') {
    return { status: raw.status };
  }
  return {
    status: 'error',
    reason: typeof raw.reason === 'string' ? raw.reason : 'capture failed',
    captureId: raw.captureId,
  };
}

export function createSystemBridge(): SystemBridge {
  return {
    inspectNativeTerminals: (ids) =>
      invokeTauri<TerminalActivity[]>('inspect_native_terminals', { ids }, []),
    openExternal: async (url) => {
      await invokeTauri<void>('open_external', { url }, undefined);
    },
    writeClipboardText: (text) => invokeTauri<boolean>('write_clipboard_text', { text }, false),
    collectFeedbackDiagnostics: async (): Promise<FeedbackDiagnosticsArchive> => {
      const raw = await invokeTauri<RawDiagnosticsPayload | null>(
        'collect_feedback_diagnostics',
        undefined,
        null,
      );
      if (raw === null) {
        return {
          bytes: new ArrayBuffer(0),
          fileName: 'kimi-code-win-rs-diagnostics.zip',
        };
      }
      return {
        bytes: new Uint8Array(raw.bytes).buffer,
        fileName: raw.filename,
      };
    },
    onFailureToast: (cb) =>
      listenTauriEvent<{ kind: Parameters<typeof cb>[0]; url?: string }>(
        'kimi:failure-toast',
        (payload) => cb(payload.kind, payload.url),
      ),
    updateServerCredential: async (token) => {
      await invokeTauri<void>('update_server_credential', { token }, undefined);
    },
    whenServerReachable: async () => {},
    showOpenDialog: (opts) =>
      invokeTauri('show_open_dialog', { opts }, { canceled: true, filePaths: [] }),
    showSaveDialog: (opts) =>
      invokeTauri('show_save_dialog', { opts }, { canceled: true, filePath: undefined }),
    saveFile: async (request) => {
      if (
        typeof request !== 'object' ||
        request === null ||
        typeof request.defaultName !== 'string' ||
        request.defaultName.trim() === '' ||
        !(request.bytes instanceof Uint8Array)
      ) {
        throw new Error('saveFile: invalid request');
      }
      return invokeTauri(
        'save_file',
        {
          defaultName: request.defaultName,
          bytes: Array.from(request.bytes),
          mimeType: request.mimeType ?? null,
        },
        { saved: false },
      );
    },
    getPathForFile: (file) => {
      const candidate = file as File & { path?: unknown };
      return typeof candidate.path === 'string' && candidate.path !== '' ? candidate.path : null;
    },
    listOpenInApps: (filePath) =>
      invokeTauri('list_open_in_apps_cmd', { filePath: filePath ?? null }, []),
    openInApp: (appId, path) =>
      invokeTauri('open_in_app_cmd', { appId, path }, { ok: false, error: 'unavailable' }),
    openRemoteInApp: (request) =>
      invokeTauri(
        'open_remote_in_app',
        {
          appId: request.appId,
          host: request.host,
          path: request.path,
          line: request.line ?? null,
          isDirectory: request.isDirectory ?? null,
        },
        { ok: false, error: 'unavailable' },
      ),
    setPreventSystemSleep: (mode) =>
      invokeTauri<PreventSleepState>('set_prevent_system_sleep', { mode }, DEFAULT_SLEEP_STATE),
    getPreventSystemSleep: () => invokeTauri<boolean>('get_prevent_system_sleep', undefined, false),
    getPreventSleepState: () =>
      invokeTauri<PreventSleepState>('get_prevent_sleep_state', undefined, DEFAULT_SLEEP_STATE),
    setPreventLidSleep: (enabled) =>
      invokeTauri<PreventSleepState>('set_prevent_lid_sleep', { enabled }, DEFAULT_SLEEP_STATE),
    log: (level, message, detail) =>
      invokeTauriFireAndForget('renderer_log', { level, message, detail }),
    reportStartupMilestone: (milestone, stage) =>
      invokeTauriFireAndForget('report_startup_milestone', { milestone, stage: stage ?? null }),
    track: (event, properties) =>
      invokeTauriFireAndForget('track_event', { event, properties: properties ?? null }),
    createNativeTerminal: async (opts) => {
      const result = await invokeTauri<{ id: string; shell: string; cwd: string } | null>(
        'create_native_terminal',
        { opts: opts ?? {} },
        null,
      );
      if (result === null) {
        throw new Error('create_native_terminal unavailable');
      }
      return result;
    },
    nativeTerminalInput: (id, data) =>
      invokeTauriFireAndForget('native_terminal_input', { id, data }),
    nativeTerminalResize: (id, cols, rows) =>
      invokeTauriFireAndForget('native_terminal_resize', { id, cols, rows }),
    closeNativeTerminal: (id) => invokeTauriFireAndForget('close_native_terminal', { id }),
    onNativeTerminalOutput: (cb) =>
      listenTauriEvent<{ id: string; data: string }>('kimi:terminal-output', (payload) => {
        if (typeof payload.id === 'string' && typeof payload.data === 'string') {
          cb(payload.id, payload.data);
        }
      }),
    onNativeTerminalExit: (cb) =>
      listenTauriEvent<{ id: string; exitCode: number | null }>('kimi:terminal-exit', (payload) => {
        if (typeof payload.id === 'string') {
          cb(payload.id, typeof payload.exitCode === 'number' ? payload.exitCode : null);
        }
      }),
    isScreenshotSupported: () => true,
    captureScreenshot: async () => {
      const raw = await invokeTauri<RawScreenshotPayload>(
        'capture_screenshot',
        undefined,
        { status: 'error', reason: 'runtime unavailable' },
      );
      return normalizeScreenshot(raw);
    },
    cancelScreenshotCapture: () => {},
    getScreenshotGuidance: async () => null,
    onScreenshotGuidance: (cb) => listenTauriEvent('kimi:screenshot-guide-changed', cb),
    screenshotGuidanceAction: async () => {},
    onScreenshotHotkey: (cb) => listenTauriEvent<unknown>('kimi:screenshot-hotkey', () => cb()),
    onScreenshotHotkeyResult: (cb) =>
      listenTauriEvent<RawScreenshotPayload>('kimi:screenshot-hotkey-result', (raw) =>
        cb(normalizeScreenshot(raw)),
      ),
    fetchProviderModels: (request) => invokeTauri('fetch_provider_models', { request }, null),
  };
}
