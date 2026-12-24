import type { WindowBridge } from '../../desktop/src/main/ipc/bridge/windowBridge';
import { asQuitConfirmDetails, type QuitBlockReason } from '../../desktop/src/shared/quit-confirm';
import { invokeTauri, invokeTauriFireAndForget, listenTauriEvent } from './tauriRuntime';

export function createWindowBridge(): WindowBridge {
  return {
    sessionLinksSupported: true,
    setTheme: (scheme) => {
      if (scheme === 'light' || scheme === 'dark' || scheme === 'system') {
        invokeTauriFireAndForget('set_theme', { scheme });
      }
    },
    popupWindowsMenu: (request) =>
      invokeTauri<{ opened: boolean }>(
        'popup_windows_menu',
        { id: request.id, x: request.x, y: request.y },
        { opened: false },
      ),
    setDockIconChoice: (choice) => {
      if (choice === 'light' || choice === 'dark') {
        invokeTauriFireAndForget('set_dock_icon_choice', { choice });
      }
    },
    onMenuAction: (cb) => listenTauriEvent<string>('kimi:menu-action', cb),
    onShortcut: (cb) => listenTauriEvent<string>('kimi:shortcut', cb),
    setOnboarded: () => invokeTauriFireAndForget('set_onboarded'),
    isFullscreen: () => invokeTauri<boolean>('is_fullscreen', undefined, false),
    onFullscreenChanged: (cb) =>
      listenTauriEvent<unknown>('kimi:fullscreen-changed', (flag) => cb(flag === true)),
    setTrayAttention: (attention) =>
      invokeTauriFireAndForget('set_tray_attention', { attention }),
    onTraySelectSession: (cb) =>
      listenTauriEvent<string>('kimi:tray-select-session', (sessionId) => {
        if (typeof sessionId === 'string' && sessionId !== '') cb(sessionId);
      }),
    setLocale: (locale) => {
      if (locale === 'en' || locale === 'zh') {
        invokeTauriFireAndForget('set_locale', { locale });
      }
    },
    setMenuShortcuts: (bindings) =>
      invokeTauriFireAndForget('set_menu_shortcuts', { bindings }),
    setMenuSuspended: (suspended) =>
      invokeTauriFireAndForget('set_menu_suspended', { suspended }),
    setTerminalMenuFocus: (focused) =>
      invokeTauriFireAndForget('set_terminal_menu_focus', { focused }),
    setGlobalShortcut: (action, binding) =>
      invokeTauri(
        'set_global_shortcut',
        { action, binding },
        { ok: false, reason: 'conflicted' as const },
      ),
    setGlobalShortcutSuspended: (suspended) =>
      invokeTauri<boolean>('set_global_shortcut_suspended', { suspended }, false),
    showWindow: () => invokeTauriFireAndForget('show_window'),
    hideWindow: () => invokeTauriFireAndForget('hide_window'),
    showSelectionContextMenu: (selectionText) =>
      invokeTauriFireAndForget('show_selection_context_menu', { selectionText }),
    setJumpList: (workspaces) => invokeTauriFireAndForget('set_jump_list', { workspaces }),
    onLaunchAction: (cb) => listenTauriEvent('kimi:launch-action', cb),
    onQuitConfirm: (cb) =>
      listenTauriEvent<unknown>('kimi:quit-confirm', (payload) => {
        if (payload === null || typeof payload !== 'object') return;
        const candidate = payload as {
          requestId?: unknown;
          reasons?: unknown;
          details?: unknown;
        };
        if (typeof candidate.requestId !== 'number' || !Number.isInteger(candidate.requestId)) {
          return;
        }
        const reasons = Array.isArray(candidate.reasons)
          ? candidate.reasons.filter(
              (r): r is QuitBlockReason => r === 'busy' || r === 'remote-control',
            )
          : [];
        cb(candidate.requestId, reasons, asQuitConfirmDetails(candidate.details));
      }),
    onQuitConfirmCancel: (cb) => listenTauriEvent<number>('kimi:quit-confirm-cancel', cb),
    respondQuitConfirm: async (choice, requestId, continueSessions) => {
      await invokeTauri<void>(
        'respond_quit_confirm',
        { choice, requestId, continueSessions: continueSessions === true },
        undefined,
      );
    },
    onDeepLinkAuth: (cb) => listenTauriEvent<unknown>('kimi:deep-link-auth', () => cb()),
    setVibrancy: (enabled) => invokeTauriFireAndForget('set_vibrancy', { enabled }),
    getVibrancy: () => invokeTauri<boolean>('get_vibrancy', undefined, true),
    setLinuxNativeTitleBar: (enabled) =>
      invokeTauri('set_linux_native_titlebar', { enabled }, { status: 'unavailable' as const }),
    openPluginDebugWindow: (payload) =>
      invokeTauri<{ opened: boolean; reused?: boolean }>(
        'open_plugin_debug_window',
        { pluginId: payload.pluginId, pluginName: payload.pluginName },
        { opened: false },
      ),
    togglePluginDebugDevTools: () =>
      invokeTauri<{ opened: boolean }>('toggle_plugin_debug_devtools', undefined, {
        opened: false,
      }),
  };
}
