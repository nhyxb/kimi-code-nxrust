use crate::diagnostics::DiagnosticsLogger;
use crate::theme_config::{
    load_theme_config, save_theme_config, PrismThemeConfig, PrismThemePatch,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ColorScheme {
    Light,
    Dark,
    #[default]
    System,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AppLocale {
    En,
    #[default]
    Zh,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedUiState {
    pub theme: ColorScheme,
    pub locale: AppLocale,
    pub onboarded: bool,
    pub vibrancy: bool,
    pub dock_icon_choice: String,
    pub update_auto_download: bool,
    pub remote_control_restore_enabled: bool,
    pub remote_control_previous_enabled: bool,
    pub runtime_env_enabled: bool,
    pub runtime_env_overrides: HashMap<String, String>,
    #[serde(default)]
    pub disable_upstream_telemetry: bool,
    pub window_bounds: Option<WindowBounds>,
}

impl Default for PersistedUiState {
    fn default() -> Self {
        Self {
            theme: ColorScheme::System,
            locale: AppLocale::Zh,
            onboarded: false,
            vibrancy: true,
            dock_icon_choice: "dark".to_string(),
            update_auto_download: true,
            remote_control_restore_enabled: false,
            remote_control_previous_enabled: false,
            runtime_env_enabled: false,
            runtime_env_overrides: HashMap::new(),
            disable_upstream_telemetry: false,
            window_bounds: None,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayAttentionItem {
    pub session_id: String,
    pub title: String,
    pub unread: bool,
    pub approvals: u32,
    pub questions: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayRecentSessionItem {
    pub session_id: String,
    pub title: String,
    pub workspace_name: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayAttention {
    pub unread: u32,
    pub approvals: u32,
    pub questions: u32,
    pub items: Vec<TrayAttentionItem>,
    pub recent_items: Vec<TrayRecentSessionItem>,
}

impl TrayAttention {
    pub fn total_badge_count(&self) -> u32 {
        self.approvals
            .saturating_add(self.questions)
            .saturating_add(self.unread)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JumpListWorkspace {
    pub name: String,
    pub root: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeConfigSnapshot {
    pub server_origin: Option<String>,
    pub server_token: Option<String>,
    pub embedded_server: bool,
    pub app_version: String,
}

pub struct AppPaths {
    pub data_dir: PathBuf,
    pub ui_state_file: PathBuf,
    pub theme_config_file: PathBuf,
    pub browser_state_file: PathBuf,
    pub themes_dir: PathBuf,
    pub logs_dir: PathBuf,
}

impl AppPaths {
    pub fn resolve(base_dir: Option<PathBuf>) -> Self {
        let data_dir = base_dir.unwrap_or_else(|| {
            dirs::data_local_dir()
                .or_else(dirs::home_dir)
                .unwrap_or_else(|| PathBuf::from("."))
                .join("KimiCodeWinRs")
        });
        let _ = fs::create_dir_all(&data_dir);
        let logs_dir = data_dir.join("logs");
        let _ = fs::create_dir_all(&logs_dir);
        let themes_dir = data_dir.join("themes");
        let _ = fs::create_dir_all(&themes_dir);
        Self {
            ui_state_file: data_dir.join("ui-state.json"),
            theme_config_file: data_dir.join("prism-theme.json"),
            browser_state_file: data_dir.join("browser-state.json"),
            themes_dir,
            logs_dir,
            data_dir,
        }
    }
}

pub fn atomic_write_json<T: Serialize>(path: &Path, value: &T) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("json.tmp");
    let raw = serde_json::to_string_pretty(value)
        .map_err(|err| std::io::Error::new(std::io::ErrorKind::InvalidData, err))?;
    fs::write(&tmp, raw)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

pub fn load_ui_state(path: &Path) -> PersistedUiState {
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str::<PersistedUiState>(&raw).unwrap_or_default(),
        Err(_) => PersistedUiState::default(),
    }
}

pub struct CoreState {
    pub paths: AppPaths,
    pub ui: Mutex<PersistedUiState>,
    pub theme: Mutex<PrismThemeConfig>,
    pub tray_attention: Mutex<TrayAttention>,
    pub jump_list: Mutex<Vec<JumpListWorkspace>>,
    pub menu_shortcuts: Mutex<HashMap<String, Option<String>>>,
    pub menu_suspended: Mutex<bool>,
    pub terminal_menu_focused: Mutex<bool>,
    pub global_shortcuts: Mutex<HashMap<String, String>>,
    pub global_shortcuts_suspended: Mutex<bool>,
    pub server_origin: Mutex<Option<String>>,
    pub server_token: Mutex<Option<String>>,
    pub embedded_server: Mutex<bool>,
    pub quitting: Mutex<bool>,
    pub quit_confirm_seq: Mutex<u64>,
    pub logger: DiagnosticsLogger,
    pub app_version: String,
}

impl CoreState {
    pub fn new(base_dir: Option<PathBuf>, app_version: String) -> Arc<Self> {
        let paths = AppPaths::resolve(base_dir);
        let ui = load_ui_state(&paths.ui_state_file);
        let theme = load_theme_config(&paths.theme_config_file);
        let logger = DiagnosticsLogger::new(paths.logs_dir.clone());
        Arc::new(Self {
            paths,
            ui: Mutex::new(ui),
            theme: Mutex::new(theme),
            tray_attention: Mutex::new(TrayAttention::default()),
            jump_list: Mutex::new(Vec::new()),
            menu_shortcuts: Mutex::new(HashMap::new()),
            menu_suspended: Mutex::new(false),
            terminal_menu_focused: Mutex::new(false),
            global_shortcuts: Mutex::new(HashMap::new()),
            global_shortcuts_suspended: Mutex::new(false),
            server_origin: Mutex::new(None),
            server_token: Mutex::new(None),
            embedded_server: Mutex::new(true),
            quitting: Mutex::new(false),
            quit_confirm_seq: Mutex::new(0),
            logger,
            app_version,
        })
    }

    pub fn update_ui<F>(&self, f: F) -> PersistedUiState
    where
        F: FnOnce(&mut PersistedUiState),
    {
        let mut guard = self.ui.lock().unwrap_or_else(|e| e.into_inner());
        f(&mut guard);
        let snapshot = guard.clone();
        let _ = atomic_write_json(&self.paths.ui_state_file, &snapshot);
        snapshot
    }

    pub fn get_theme(&self) -> PrismThemeConfig {
        self.theme.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn patch_theme(&self, patch: PrismThemePatch) -> PrismThemeConfig {
        let mut guard = self.theme.lock().unwrap_or_else(|e| e.into_inner());
        let next = guard.apply_patch(patch);
        *guard = next.clone();
        let _ = save_theme_config(&self.paths.theme_config_file, &next);
        next
    }

    pub fn runtime_snapshot(&self) -> RuntimeConfigSnapshot {
        RuntimeConfigSnapshot {
            server_origin: self
                .server_origin
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .clone(),
            server_token: self
                .server_token
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .clone(),
            embedded_server: *self
                .embedded_server
                .lock()
                .unwrap_or_else(|e| e.into_inner()),
            app_version: self.app_version.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn persists_ui_state_updates_across_reloads() {
        let dir = tempdir().expect("tempdir");
        let state = CoreState::new(Some(dir.path().to_path_buf()), "1.7.2".to_string());
        state.update_ui(|u| {
            u.theme = ColorScheme::Dark;
            u.locale = AppLocale::En;
            u.onboarded = true;
            u.window_bounds = Some(WindowBounds {
                x: 100,
                y: 80,
                width: 1440,
                height: 900,
                maximized: false,
            });
        });

        let reloaded = CoreState::new(Some(dir.path().to_path_buf()), "1.7.2".to_string());
        let ui = reloaded.ui.lock().unwrap();
        assert_eq!(ui.theme, ColorScheme::Dark);
        assert_eq!(ui.locale, AppLocale::En);
        assert!(ui.onboarded);
        assert_eq!(ui.window_bounds.unwrap().width, 1440);
    }
}
