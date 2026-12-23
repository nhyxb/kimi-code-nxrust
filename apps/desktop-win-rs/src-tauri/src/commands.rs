use crate::browser_compat::BrowserCompatManager;
use crate::deep_link::is_safe_external_url;
use crate::diagnostics::FeedbackDiagnosticsArchive;
use crate::server::ServerSupervisor;
use crate::shell_ui::{popup_menu_at, refresh_tray, show_main_window};
use crate::state::{
    AppLocale, ColorScheme, CoreState, JumpListWorkspace, RuntimeConfigSnapshot, TrayAttention,
};
use crate::terminal::{
    NativeTerminalCreateOptions, NativeTerminalInfo, TerminalActivity, TerminalManager,
};
use crate::theme_config::{PrismThemeConfig, PrismThemePatch};
use crate::win32::dwm::apply_window_appearance;
use crate::win32::open_in::{list_open_in_apps, open_path_in_app, OpenInApp, OpenInResult};
use crate::win32::power::{PowerController, PreventSleepState, SleepPreventionMode};
use crate::win32::taskbar::flash_window_taskbar;
use crate::win32::window_enum::{
    capture_primary_screen_png, enumerate_visible_windows, WindowRect,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::GlobalShortcutExt;

pub struct RuntimeServices {
    pub core: Arc<CoreState>,
    pub server: Arc<ServerSupervisor>,
    pub terminal: Arc<TerminalManager>,
    pub power: Arc<PowerController>,
    pub browser: Arc<BrowserCompatManager>,
}

fn apply_dwm_from_state(app: &AppHandle, core: &CoreState) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let theme = core.get_theme();
    let scheme = core.ui.lock().unwrap_or_else(|e| e.into_inner()).theme;
    let is_dark = match theme.variant {
        crate::theme_config::PrismVariant::Nocturne => true,
        crate::theme_config::PrismVariant::Moonlight => false,
        _ => match scheme {
            ColorScheme::Dark => true,
            ColorScheme::Light => false,
            ColorScheme::System => win
                .theme()
                .map(|t| matches!(t, tauri::Theme::Dark))
                .unwrap_or(true),
        },
    };
    #[cfg(windows)]
    if let Ok(hwnd) = win.hwnd() {
        apply_window_appearance(
            hwnd.0 as isize,
            is_dark,
            theme.backdrop,
            theme.dwm_border_rgb(is_dark),
        );
    }
    #[cfg(not(windows))]
    {
        apply_window_appearance(0, is_dark, theme.backdrop, theme.dwm_border_rgb(is_dark));
    }
}

#[tauri::command]
pub fn get_runtime_config(svc: State<'_, RuntimeServices>) -> RuntimeConfigSnapshot {
    svc.core.runtime_snapshot()
}

#[tauri::command]
pub fn get_prism_theme(svc: State<'_, RuntimeServices>) -> PrismThemeConfig {
    svc.core.get_theme()
}

#[tauri::command]
pub fn update_prism_theme(
    app: AppHandle,
    svc: State<'_, RuntimeServices>,
    patch: PrismThemePatch,
) -> PrismThemeConfig {
    let updated = svc.core.patch_theme(patch);
    apply_dwm_from_state(&app, &svc.core);
    let _ = app.emit("prism:theme-updated", &updated);
    updated
}

#[tauri::command]
pub fn window_control(app: AppHandle, action: String) -> Result<bool, String> {
    let Some(win) = app.get_webview_window("main") else {
        return Ok(false);
    };
    match action.as_str() {
        "minimize" => win.minimize().map_err(|e| e.to_string())?,
        "maximize" => win.maximize().map_err(|e| e.to_string())?,
        "unmaximize" => win.unmaximize().map_err(|e| e.to_string())?,
        "toggle-maximize" => {
            if win.is_maximized().unwrap_or(false) {
                win.unmaximize().map_err(|e| e.to_string())?;
            } else {
                win.maximize().map_err(|e| e.to_string())?;
            }
        }
        "close" => win.close().map_err(|e| e.to_string())?,
        "start-dragging" => win.start_dragging().map_err(|e| e.to_string())?,
        "is-maximized" => return Ok(win.is_maximized().unwrap_or(false)),
        _ => return Ok(false),
    }
    Ok(win.is_maximized().unwrap_or(false))
}

#[tauri::command]
pub fn set_theme(app: AppHandle, svc: State<'_, RuntimeServices>, scheme: ColorScheme) {
    svc.core.update_ui(|u| u.theme = scheme);
    apply_dwm_from_state(&app, &svc.core);
}

#[tauri::command]
pub fn popup_windows_menu(
    app: AppHandle,
    svc: State<'_, RuntimeServices>,
    id: String,
    x: f64,
    y: f64,
) -> Result<Value, String> {
    let opened = popup_menu_at(&app, &svc.core, &id, x, y)?;
    Ok(json!({ "opened": opened }))
}

#[tauri::command]
pub fn set_dock_icon_choice(svc: State<'_, RuntimeServices>, choice: String) {
    if choice == "light" || choice == "dark" {
        svc.core.update_ui(|u| u.dock_icon_choice = choice);
    }
}

#[tauri::command]
pub fn set_onboarded(svc: State<'_, RuntimeServices>) {
    svc.core.update_ui(|u| u.onboarded = true);
}

#[tauri::command]
pub fn is_fullscreen(app: AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|w| w.is_fullscreen().ok())
        .unwrap_or(false)
}

#[tauri::command]
pub fn set_tray_attention(
    app: AppHandle,
    svc: State<'_, RuntimeServices>,
    attention: TrayAttention,
) {
    let prev_total = svc
        .core
        .tray_attention
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .total_badge_count();
    let next_total = attention.total_badge_count();
    *svc.core
        .tray_attention
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = attention;
    refresh_tray(&app, &svc.core);

    if let Some(win) = app.get_webview_window("main") {
        let focused = win.is_focused().unwrap_or(false);
        #[cfg(windows)]
        if let Ok(hwnd) = win.hwnd() {
            if next_total > prev_total && !focused {
                flash_window_taskbar(hwnd.0 as isize, true);
            } else if next_total == 0 {
                flash_window_taskbar(hwnd.0 as isize, false);
            }
        }
        #[cfg(not(windows))]
        {
            let _ = (focused, prev_total, next_total);
            flash_window_taskbar(0, false);
        }
    }
}

#[tauri::command]
pub fn set_locale(app: AppHandle, svc: State<'_, RuntimeServices>, locale: AppLocale) {
    svc.core.update_ui(|u| u.locale = locale);
    refresh_tray(&app, &svc.core);
}

#[tauri::command]
pub fn set_menu_shortcuts(
    svc: State<'_, RuntimeServices>,
    bindings: HashMap<String, Option<String>>,
) {
    *svc.core
        .menu_shortcuts
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = bindings;
}

#[tauri::command]
pub fn set_menu_suspended(svc: State<'_, RuntimeServices>, suspended: bool) {
    *svc.core
        .menu_suspended
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = suspended;
}

#[tauri::command]
pub fn set_terminal_menu_focus(svc: State<'_, RuntimeServices>, focused: bool) {
    *svc.core
        .terminal_menu_focused
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = focused;
}

const ALLOWED_RUNTIME_ENV_KEYS: &[&str] = &[
    "KIMI_CODE_HOME",
    "KIMI_CODE_OAUTH_HOST",
    "KIMI_CODE_BASE_URL",
    "KIMI_CODE_REMOTE_CONTROL_RELAY_URL",
];

fn validate_runtime_environment_overrides(
    raw_json: &str,
) -> Result<HashMap<String, String>, (&'static str, String, Option<String>)> {
    if raw_json.trim().is_empty() {
        return Ok(HashMap::new());
    }
    let parsed: HashMap<String, String> =
        serde_json::from_str(raw_json).map_err(|err| ("invalid-json", err.to_string(), None))?;
    for key in parsed.keys() {
        if !ALLOWED_RUNTIME_ENV_KEYS.contains(&key.as_str()) {
            return Err((
                "unknown-key",
                format!("unsupported environment key: {key}"),
                Some(key.clone()),
            ));
        }
    }
    Ok(parsed)
}

fn register_shortcut_binding(app: &AppHandle, action: &str, binding: &str) -> Result<(), String> {
    let action_name = action.to_string();
    let app_clone = app.clone();
    app.global_shortcut()
        .on_shortcut(binding, move |_app, _shortcut, event| {
            if matches!(
                event.state,
                tauri_plugin_global_shortcut::ShortcutState::Pressed
            ) {
                if action_name == "screenshot" {
                    let _ = app_clone.emit("kimi:screenshot-hotkey", ());
                    let emit_app = app_clone.clone();
                    tauri::async_runtime::spawn(async move {
                        let resp = capture_screenshot().await;
                        let _ = emit_app.emit("kimi:screenshot-hotkey-result", &resp);
                    });
                } else {
                    let _ = app_clone.emit("kimi:shortcut", action_name.clone());
                }
            }
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_global_shortcut(
    app: AppHandle,
    svc: State<'_, RuntimeServices>,
    action: String,
    binding: Option<String>,
) -> Result<Value, String> {
    let mut map = svc
        .core
        .global_shortcuts
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    if let Some(prev) = map.remove(&action) {
        let _ = app.global_shortcut().unregister(prev.as_str());
    }
    let Some(next) = binding.filter(|s| !s.trim().is_empty()) else {
        return Ok(json!({ "ok": true }));
    };
    match register_shortcut_binding(&app, &action, next.as_str()) {
        Ok(()) => {
            map.insert(action, next);
            Ok(json!({ "ok": true }))
        }
        Err(_) => Ok(json!({ "ok": false, "reason": "conflicted" })),
    }
}

#[tauri::command]
pub async fn set_global_shortcut_suspended(
    app: AppHandle,
    svc: State<'_, RuntimeServices>,
    suspended: bool,
) -> Result<bool, String> {
    *svc.core
        .global_shortcuts_suspended
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = suspended;
    if suspended {
        let _ = app.global_shortcut().unregister_all();
    } else {
        let bindings: Vec<(String, String)> = svc
            .core
            .global_shortcuts
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect();
        for (action, binding) in bindings {
            let _ = register_shortcut_binding(&app, &action, &binding);
        }
    }
    Ok(true)
}

#[tauri::command]
pub fn show_window(app: AppHandle) {
    show_main_window(&app);
}

#[tauri::command]
pub fn hide_window(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
    }
}

#[tauri::command]
pub fn show_selection_context_menu(app: AppHandle, selection_text: String) {
    if selection_text.is_empty() {
        return;
    }
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    if let Ok(copy_item) = tauri::menu::PredefinedMenuItem::copy(&app, None) {
        if let Ok(menu) = tauri::menu::MenuBuilder::new(&app).item(&copy_item).build() {
            let _ = win.popup_menu(&menu);
        }
    }
}

#[tauri::command]
pub fn set_jump_list(svc: State<'_, RuntimeServices>, workspaces: Vec<JumpListWorkspace>) {
    *svc.core.jump_list.lock().unwrap_or_else(|e| e.into_inner()) = workspaces;
}

#[tauri::command]
pub fn respond_quit_confirm(
    app: AppHandle,
    svc: State<'_, RuntimeServices>,
    choice: String,
    _request_id: u64,
    _continue_sessions: bool,
) {
    if choice == "quit" {
        *svc.core.quitting.lock().unwrap_or_else(|e| e.into_inner()) = true;
        svc.terminal.close_all();
        svc.server.shutdown_sync();
        app.exit(0);
    }
}

#[tauri::command]
pub fn set_vibrancy(app: AppHandle, svc: State<'_, RuntimeServices>, enabled: bool) {
    svc.core.update_ui(|u| u.vibrancy = enabled);
    let backdrop = if enabled {
        crate::theme_config::WindowsBackdrop::Mica
    } else {
        crate::theme_config::WindowsBackdrop::Solid
    };
    svc.core.patch_theme(PrismThemePatch {
        backdrop: Some(backdrop),
        ..Default::default()
    });
    apply_dwm_from_state(&app, &svc.core);
}

#[tauri::command]
pub fn get_vibrancy(svc: State<'_, RuntimeServices>) -> bool {
    svc.core
        .ui
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .vibrancy
}

#[tauri::command]
pub fn set_linux_native_titlebar(_enabled: bool) -> Value {
    json!({ "status": "unavailable" })
}

#[tauri::command]
pub fn get_update_status() -> Value {
    json!({ "state": "idle" })
}

#[tauri::command]
pub fn check_for_updates() -> Value {
    json!({ "outcome": "unsupported" })
}

#[tauri::command]
pub fn download_update() {}

#[tauri::command]
pub fn install_update() {}

#[tauri::command]
pub fn get_update_auto_download(svc: State<'_, RuntimeServices>) -> bool {
    svc.core
        .ui
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .update_auto_download
}

#[tauri::command]
pub fn set_update_auto_download(svc: State<'_, RuntimeServices>, enabled: bool) {
    svc.core.update_ui(|u| u.update_auto_download = enabled);
}

#[tauri::command]
pub fn get_remote_control_restore_state(svc: State<'_, RuntimeServices>) -> Value {
    let ui = svc.core.ui.lock().unwrap_or_else(|e| e.into_inner());
    json!({
        "restoreEnabled": ui.remote_control_restore_enabled,
        "previousEnabled": ui.remote_control_previous_enabled
    })
}

#[tauri::command]
pub fn set_remote_control_restore_state(
    svc: State<'_, RuntimeServices>,
    restore_enabled: Option<bool>,
    previous_enabled: Option<bool>,
) {
    svc.core.update_ui(|u| {
        if let Some(v) = restore_enabled {
            u.remote_control_restore_enabled = v;
        }
        if let Some(v) = previous_enabled {
            u.remote_control_previous_enabled = v;
        }
    });
}

#[tauri::command]
pub fn get_canary_info() -> Value {
    json!({ "enabled": false, "isCanaryBuild": false, "isRealCanaryBuild": false })
}

#[tauri::command]
pub fn canary_import_stable_settings() -> Value {
    json!({ "status": "unavailable" })
}

#[tauri::command]
pub fn get_pr_preview_state(svc: State<'_, RuntimeServices>) -> Value {
    json!({
        "available": false,
        "hostVersion": svc.core.app_version,
        "active": null,
        "lastRollback": null,
        "update": null
    })
}

#[tauri::command]
pub fn get_runtime_environment_state(svc: State<'_, RuntimeServices>) -> Value {
    let ui = svc.core.ui.lock().unwrap_or_else(|e| e.into_inner());
    json!({
        "available": true,
        "enabled": ui.runtime_env_enabled,
        "overrides": ui.runtime_env_overrides,
        "appliedEnabled": ui.runtime_env_enabled,
        "appliedOverrides": ui.runtime_env_overrides
    })
}

#[tauri::command]
pub fn save_runtime_environment(
    svc: State<'_, RuntimeServices>,
    enabled: bool,
    raw_json: String,
) -> Value {
    match validate_runtime_environment_overrides(&raw_json) {
        Ok(overrides) => {
            svc.core.update_ui(|u| {
                u.runtime_env_enabled = enabled;
                u.runtime_env_overrides = overrides.clone();
            });
            json!({
                "status": "saved",
                "restarting": false,
                "state": {
                    "available": true,
                    "enabled": enabled,
                    "overrides": overrides,
                    "appliedEnabled": enabled,
                    "appliedOverrides": overrides
                }
            })
        }
        Err((code, message, field)) => {
            let mut body = json!({
                "status": "invalid",
                "code": code,
                "message": message
            });
            if let (Some(obj), Some(field_name)) = (body.as_object_mut(), field) {
                obj.insert("field".to_string(), Value::String(field_name));
            }
            body
        }
    }
}

#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    if !is_safe_external_url(&url) {
        return Err("blocked unsafe URL scheme".to_string());
    }
    tauri_plugin_opener::open_url(&url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_clipboard_text(app: AppHandle, text: String) -> bool {
    app.clipboard().write_text(text).is_ok()
}

#[tauri::command]
pub fn collect_feedback_diagnostics(
    svc: State<'_, RuntimeServices>,
) -> Result<FeedbackDiagnosticsArchive, String> {
    let meta = json!({
        "theme": svc.core.get_theme(),
        "server": svc.server.current_endpoint().map(|e| json!({
            "origin": e.origin,
            "embedded": e.embedded
        }))
    });
    svc.core
        .logger
        .collect_archive(&svc.core.app_version, &meta)
}

#[tauri::command]
pub fn update_server_credential(svc: State<'_, RuntimeServices>, token: String) {
    *svc.core
        .server_token
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = if token.is_empty() { None } else { Some(token) };
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenDialogInput {
    pub title: Option<String>,
    pub default_path: Option<String>,
    pub properties: Option<Vec<String>>,
}

#[tauri::command]
pub async fn show_open_dialog(app: AppHandle, opts: OpenDialogInput) -> Result<Value, String> {
    let props = opts.properties.unwrap_or_default();
    let pick_dir = props.iter().any(|p| p == "openDirectory");
    let multi = props.iter().any(|p| p == "multiSelections");

    let mut builder = app.dialog().file();
    if let Some(title) = opts.title {
        builder = builder.set_title(title);
    }
    if let Some(path) = opts.default_path {
        builder = builder.set_directory(path);
    }

    let (tx, rx) = tokio::sync::oneshot::channel::<Vec<String>>();
    if pick_dir {
        if multi {
            builder.pick_folders(move |folders| {
                let list = folders
                    .unwrap_or_default()
                    .into_iter()
                    .filter_map(|p| {
                        p.into_path()
                            .ok()
                            .map(|pb| pb.to_string_lossy().into_owned())
                    })
                    .collect();
                let _ = tx.send(list);
            });
        } else {
            builder.pick_folder(move |folder| {
                let list = folder
                    .and_then(|p| p.into_path().ok())
                    .map(|pb| vec![pb.to_string_lossy().into_owned()])
                    .unwrap_or_default();
                let _ = tx.send(list);
            });
        }
    } else if multi {
        builder.pick_files(move |files| {
            let list = files
                .unwrap_or_default()
                .into_iter()
                .filter_map(|p| {
                    p.into_path()
                        .ok()
                        .map(|pb| pb.to_string_lossy().into_owned())
                })
                .collect();
            let _ = tx.send(list);
        });
    } else {
        builder.pick_file(move |file| {
            let list = file
                .and_then(|p| p.into_path().ok())
                .map(|pb| vec![pb.to_string_lossy().into_owned()])
                .unwrap_or_default();
            let _ = tx.send(list);
        });
    }

    let paths = rx.await.unwrap_or_default();
    Ok(json!({
        "canceled": paths.is_empty(),
        "filePaths": paths
    }))
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveDialogInput {
    pub title: Option<String>,
    pub default_path: Option<String>,
}

#[tauri::command]
pub async fn show_save_dialog(app: AppHandle, opts: SaveDialogInput) -> Result<Value, String> {
    let mut builder = app.dialog().file();
    if let Some(title) = opts.title {
        builder = builder.set_title(title);
    }
    if let Some(path) = opts.default_path {
        builder = builder.set_file_name(path);
    }
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<String>>();
    builder.save_file(move |file| {
        let out = file
            .and_then(|p| p.into_path().ok())
            .map(|pb| pb.to_string_lossy().into_owned());
        let _ = tx.send(out);
    });
    let file_path = rx.await.ok().flatten();
    Ok(json!({
        "canceled": file_path.is_none(),
        "filePath": file_path
    }))
}

#[tauri::command]
pub fn list_open_in_apps_cmd(file_path: Option<String>) -> Vec<OpenInApp> {
    list_open_in_apps(file_path.as_deref())
}

#[tauri::command]
pub fn open_in_app_cmd(app_id: String, path: String) -> OpenInResult {
    open_path_in_app(&app_id, &path)
}

#[tauri::command]
pub fn set_prevent_system_sleep(
    svc: State<'_, RuntimeServices>,
    mode: SleepPreventionMode,
) -> PreventSleepState {
    svc.power.set_system_mode(mode)
}

#[tauri::command]
pub fn get_prevent_system_sleep(svc: State<'_, RuntimeServices>) -> bool {
    svc.power.is_preventing_system_sleep()
}

#[tauri::command]
pub fn get_prevent_sleep_state(svc: State<'_, RuntimeServices>) -> PreventSleepState {
    svc.power.current_state()
}

#[tauri::command]
pub fn set_prevent_lid_sleep(svc: State<'_, RuntimeServices>, enabled: bool) -> PreventSleepState {
    svc.power.set_lid_prevention(enabled)
}

#[tauri::command]
pub fn renderer_log(
    svc: State<'_, RuntimeServices>,
    level: String,
    message: String,
    detail: Option<Value>,
) {
    svc.core
        .logger
        .append_line("renderer", &level, &message, detail.as_ref());
}

#[tauri::command]
pub fn report_startup_milestone(
    svc: State<'_, RuntimeServices>,
    milestone: String,
    stage: Option<String>,
) {
    svc.core.logger.append_line(
        "startup",
        "info",
        &milestone,
        stage.map(Value::String).as_ref(),
    );
}

#[tauri::command]
pub fn track_event(svc: State<'_, RuntimeServices>, event: String, properties: Option<Value>) {
    svc.core
        .logger
        .append_line("telemetry", "info", &event, properties.as_ref());
}

#[tauri::command]
pub fn create_native_terminal(
    app: AppHandle,
    svc: State<'_, RuntimeServices>,
    opts: Option<NativeTerminalCreateOptions>,
) -> Result<NativeTerminalInfo, String> {
    svc.terminal.create(&app, opts.unwrap_or_default())
}

#[tauri::command]
pub fn native_terminal_input(
    svc: State<'_, RuntimeServices>,
    id: String,
    data: String,
) -> Result<(), String> {
    svc.terminal.write_input(&id, &data)
}

#[tauri::command]
pub fn native_terminal_resize(
    svc: State<'_, RuntimeServices>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    svc.terminal.resize(&id, cols, rows)
}

#[tauri::command]
pub fn close_native_terminal(svc: State<'_, RuntimeServices>, id: String) {
    svc.terminal.close(&id);
}

#[tauri::command]
pub fn inspect_native_terminals(
    svc: State<'_, RuntimeServices>,
    ids: Vec<String>,
) -> Vec<TerminalActivity> {
    svc.terminal.inspect(&ids)
}

#[tauri::command]
pub fn list_screenshot_windows(excluded_ids: Option<Vec<u64>>) -> Vec<WindowRect> {
    enumerate_visible_windows(excluded_ids.as_deref().unwrap_or(&[]))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotCaptureResponse {
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub png_bytes: Option<Vec<u8>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub capture_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[tauri::command]
pub async fn capture_screenshot() -> ScreenshotCaptureResponse {
    let result = tokio::task::spawn_blocking(capture_primary_screen_png).await;
    match result {
        Ok(Ok(bytes)) => ScreenshotCaptureResponse {
            status: "ok".to_string(),
            png_bytes: Some(bytes),
            comment: Some(String::new()),
            capture_id: Some(uuid::Uuid::new_v4().to_string()),
            reason: None,
        },
        Ok(Err(reason)) => ScreenshotCaptureResponse {
            status: "error".to_string(),
            png_bytes: None,
            comment: None,
            capture_id: None,
            reason: Some(reason),
        },
        Err(err) => ScreenshotCaptureResponse {
            status: "error".to_string(),
            png_bytes: None,
            comment: None,
            capture_id: None,
            reason: Some(err.to_string()),
        },
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderModelsFetchRequest {
    pub url: String,
    pub headers: HashMap<String, String>,
    pub timeout_ms: u64,
}

#[tauri::command]
pub async fn fetch_provider_models(request: ProviderModelsFetchRequest) -> Value {
    if !request.url.starts_with("http://") && !request.url.starts_with("https://") {
        return json!({ "ok": false, "kind": "network" });
    }
    let timeout = std::time::Duration::from_millis(request.timeout_ms.clamp(500, 60_000));
    let client = match reqwest::Client::builder().timeout(timeout).build() {
        Ok(c) => c,
        Err(_) => return json!({ "ok": false, "kind": "network" }),
    };
    let mut req = client.get(&request.url);
    for (k, v) in request.headers {
        req = req.header(k, v);
    }
    match req.send().await {
        Ok(resp) => {
            let status = resp.status().as_u16();
            match resp.text().await {
                Ok(body) => json!({ "ok": true, "status": status, "body": body }),
                Err(_) => json!({ "ok": false, "kind": "network" }),
            }
        }
        Err(err) => {
            let kind = if err.is_timeout() {
                "timeout"
            } else {
                "network"
            };
            json!({ "ok": false, "kind": kind })
        }
    }
}

#[tauri::command]
pub fn browser_get_sessions(svc: State<'_, RuntimeServices>) -> Vec<Value> {
    svc.browser.get_sessions()
}

#[tauri::command]
pub fn browser_save_sessions(svc: State<'_, RuntimeServices>, sessions: Vec<Value>) {
    svc.browser.save_sessions(sessions);
}

#[tauri::command]
pub fn browser_get_state(svc: State<'_, RuntimeServices>, browser_id: String) -> Value {
    svc.browser.get_state(&browser_id)
}

#[tauri::command]
pub fn browser_navigate(
    svc: State<'_, RuntimeServices>,
    browser_id: String,
    address: String,
) -> Value {
    svc.browser.navigate(&browser_id, &address)
}

#[tauri::command]
pub fn browser_clone(
    svc: State<'_, RuntimeServices>,
    source_id: String,
    target_id: String,
) -> Value {
    svc.browser.clone_state(&source_id, &target_id)
}

#[tauri::command]
pub fn browser_close(svc: State<'_, RuntimeServices>, browser_id: String) {
    svc.browser.close(&browser_id);
}

#[tauri::command]
pub fn browser_get_data(svc: State<'_, RuntimeServices>) -> Value {
    svc.browser.get_data_snapshot()
}

#[tauri::command]
pub fn browser_update_preferences(svc: State<'_, RuntimeServices>, patch: Value) -> Value {
    svc.browser.update_preferences(patch)
}

#[tauri::command]
pub async fn browser_choose_agent_download_directory(
    app: AppHandle,
    svc: State<'_, RuntimeServices>,
) -> Result<Value, String> {
    let default_dir = svc.browser.current_agent_download_path();
    let mut builder = app.dialog().file();
    if !default_dir.is_empty() && std::path::Path::new(&default_dir).exists() {
        builder = builder.set_directory(default_dir);
    }
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<String>>();
    builder.pick_folder(move |folder| {
        let chosen = folder
            .and_then(|p| p.into_path().ok())
            .map(|pb| pb.to_string_lossy().into_owned());
        let _ = tx.send(chosen);
    });
    if let Ok(Some(directory)) = rx.await {
        return Ok(svc.browser.set_agent_download_directory(directory));
    }
    Ok(svc.browser.get_data_snapshot())
}

#[tauri::command]
pub async fn browser_check_downloads_access(
    svc: State<'_, RuntimeServices>,
) -> Result<Value, String> {
    let browser = Arc::clone(&svc.browser);
    let snapshot = tokio::task::spawn_blocking(move || browser.check_downloads_access())
        .await
        .unwrap_or_else(|_| svc.browser.get_data_snapshot());
    Ok(snapshot)
}

#[tauri::command]
pub fn browser_clear_history(svc: State<'_, RuntimeServices>) -> Value {
    svc.browser.clear_history()
}

#[tauri::command]
pub fn browser_get_sites(svc: State<'_, RuntimeServices>) -> Vec<Value> {
    svc.browser.get_sites()
}

#[tauri::command]
pub fn browser_get_site(svc: State<'_, RuntimeServices>, origin: String) -> Value {
    svc.browser.get_site(&origin)
}

#[tauri::command]
pub fn browser_set_site_permission(
    svc: State<'_, RuntimeServices>,
    origin: String,
    permission: String,
    setting: String,
) -> Value {
    svc.browser
        .set_site_permission(&origin, &permission, &setting)
}

#[tauri::command]
pub fn browser_set_site_autoplay(
    svc: State<'_, RuntimeServices>,
    origin: String,
    setting: String,
) -> Value {
    svc.browser
        .set_site_field(&origin, "autoplay", Value::String(setting))
}

#[tauri::command]
pub fn browser_set_site_sound(
    svc: State<'_, RuntimeServices>,
    origin: String,
    setting: String,
) -> Value {
    svc.browser
        .set_site_field(&origin, "sound", Value::String(setting))
}

#[tauri::command]
pub fn browser_clear_site_data(svc: State<'_, RuntimeServices>, origin: String) -> Value {
    svc.browser.clear_site_data(&origin)
}

#[tauri::command]
pub fn browser_get_downloads(svc: State<'_, RuntimeServices>) -> Vec<Value> {
    svc.browser.get_downloads()
}

#[tauri::command]
pub fn browser_clear_downloads(svc: State<'_, RuntimeServices>) -> Value {
    svc.browser.clear_downloads()
}

#[tauri::command]
pub fn browser_remove_download(svc: State<'_, RuntimeServices>, id: String) -> bool {
    svc.browser.remove_download(&id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runtime_env_allows_known_keys_and_rejects_unknown_or_invalid() {
        assert!(validate_runtime_environment_overrides("")
            .unwrap()
            .is_empty());
        let ok = validate_runtime_environment_overrides(
            r#"{"KIMI_CODE_BASE_URL":"https://api.kimi.com"}"#,
        )
        .expect("valid key");
        assert_eq!(
            ok.get("KIMI_CODE_BASE_URL").map(String::as_str),
            Some("https://api.kimi.com")
        );

        let err_unknown =
            validate_runtime_environment_overrides(r#"{"PATH":"C:\\evil"}"#).unwrap_err();
        assert_eq!(err_unknown.0, "unknown-key");
        assert_eq!(err_unknown.2.as_deref(), Some("PATH"));

        let err_json = validate_runtime_environment_overrides("{not-json").unwrap_err();
        assert_eq!(err_json.0, "invalid-json");
    }
}
