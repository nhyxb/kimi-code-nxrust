import type { ReleaseBridge } from '../../desktop/src/main/ipc/bridge/releaseBridge';
import { invokeTauri, listenTauriEvent } from './tauriRuntime';

const EMPTY_PR_PREVIEW = {
  available: false,
  hostVersion: '1.9.0',
  active: null,
  lastRollback: null,
  update: null,
};

export function createReleaseBridge(): ReleaseBridge {
  return {
    getUpdateStatus: () => invokeTauri('get_update_status', undefined, { state: 'idle' as const }),
    checkForUpdates: () =>
      invokeTauri('check_for_updates', undefined, { outcome: 'unsupported' as const }),
    onUpdateStatus: (cb) => listenTauriEvent('kimi:update-status', cb),
    downloadUpdate: async () => {
      await invokeTauri<void>('download_update', undefined, undefined);
    },
    installUpdate: async () => {
      await invokeTauri<void>('install_update', undefined, undefined);
    },
    getUpdateAutoDownload: () => invokeTauri<boolean>('get_update_auto_download', undefined, true),
    setUpdateAutoDownload: async (enabled) => {
      await invokeTauri<void>('set_update_auto_download', { enabled }, undefined);
    },
    getRemoteControlRestoreState: () =>
      invokeTauri('get_remote_control_restore_state', undefined, {
        restoreEnabled: false,
        previousEnabled: false,
      }),
    setRemoteControlRestoreState: async (patch) => {
      await invokeTauri<void>(
        'set_remote_control_restore_state',
        {
          restoreEnabled: patch.restoreEnabled,
          previousEnabled: patch.previousEnabled,
        },
        undefined,
      );
    },
    onRemoteControlRestoreFinished: (cb) =>
      listenTauriEvent<unknown>('kimi:remote-control-restore-finished', () => cb()),
    getCanaryInfo: () =>
      invokeTauri('get_canary_info', undefined, {
        enabled: false,
        isCanaryBuild: false,
        isRealCanaryBuild: false,
      }),
    canaryImportStableSettings: () =>
      invokeTauri('canary_import_stable_settings', undefined, { status: 'unavailable' as const }),
    getPrPreviewState: () => invokeTauri('get_pr_preview_state', undefined, EMPTY_PR_PREVIEW),
    checkPrPreviewUpdate: () => invokeTauri('get_pr_preview_state', undefined, EMPTY_PR_PREVIEW),
    startPrPreview: async () => ({ status: 'unavailable' as const }),
    openPrPreviewWindow: async () => ({ status: 'unavailable' as const }),
    cancelPrPreviewDownload: async () => {},
    exitPrPreview: async () => ({ status: 'unavailable' as const }),
    dismissPrPreviewRollback: async () => {},
    onPrPreviewProgress: (cb) => listenTauriEvent('kimi:pr-preview-progress', cb),
    onPrPreviewState: (cb) => listenTauriEvent('kimi:pr-preview-state', cb),
    getRuntimeEnvironmentState: () =>
      invokeTauri('get_runtime_environment_state', undefined, {
        available: true,
        enabled: false,
        overrides: {},
        appliedEnabled: false,
        appliedOverrides: {},
      }),
    saveRuntimeEnvironment: (input) =>
      invokeTauri(
        'save_runtime_environment',
        { enabled: input.enabled, rawJson: input.rawJson },
        { status: 'unavailable' as const },
      ),
  };
}
