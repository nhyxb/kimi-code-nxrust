use crate::state::atomic_write_json;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub const DEFAULT_BROWSER_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";

const MAX_HISTORY_ITEMS: usize = 200;
const MAX_SAVED_PRESETS: usize = 20;
const MAX_CUSTOM_UA_LEN: usize = 512;
const MAX_PRESET_NAME_LEN: usize = 60;
const MAX_PATH_LEN: usize = 4096;
const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

const VALID_SEARCH_ENGINES: &[&str] = &["google", "bing", "duckduckgo", "baidu"];
const VALID_AUTOPLAY: &[&str] = &["block", "allow"];
const VALID_SOUND: &[&str] = &["muted", "on"];
const VALID_SITE_AUTOPLAY: &[&str] = &["default", "allow", "block"];
const VALID_SITE_SOUND: &[&str] = &["default", "on", "muted"];
const VALID_SITE_PERMISSIONS: &[&str] = &[
    "location",
    "camera",
    "microphone",
    "notifications",
    "clipboard",
    "clipboardWrite",
    "fullscreen",
    "midi",
    "midiSysex",
];
const VALID_SITE_SETTINGS: &[&str] = &["ask", "allow", "block"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserUserAgentSavedPreset {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum AgentDownloadLimit {
    #[default]
    Default,
    Unlimited,
    Bytes(u64),
}

impl AgentDownloadLimit {
    fn is_default(&self) -> bool {
        matches!(self, Self::Default)
    }
}

impl Serialize for AgentDownloadLimit {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Default | Self::Unlimited => serializer.serialize_none(),
            Self::Bytes(bytes) => serializer.serialize_u64(*bytes),
        }
    }
}

impl<'de> Deserialize<'de> for AgentDownloadLimit {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = Option::<Value>::deserialize(deserializer)?;
        Ok(match raw {
            None | Some(Value::Null) => Self::Unlimited,
            Some(Value::Number(n)) => match n.as_u64() {
                Some(v) if (1..=MAX_SAFE_INTEGER).contains(&v) => Self::Bytes(v),
                _ => Self::Default,
            },
            _ => Self::Default,
        })
    }
}

fn default_true() -> bool {
    true
}

fn default_search_engine() -> String {
    "google".to_string()
}

fn default_autoplay() -> String {
    "block".to_string()
}

fn default_sound() -> String {
    "muted".to_string()
}

fn default_zoom_factor() -> f64 {
    1.0
}

fn default_downloads_access() -> String {
    "unknown".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserPreferences {
    #[serde(default = "default_true")]
    pub agent_control: bool,
    #[serde(default)]
    pub subagent_control: bool,
    #[serde(default)]
    pub agent_local_files: bool,
    #[serde(default = "default_search_engine")]
    pub search_engine: String,
    #[serde(default = "default_autoplay")]
    pub autoplay: String,
    #[serde(default = "default_sound")]
    pub sound: String,
    #[serde(default = "default_true")]
    pub ask_where_to_save: bool,
    #[serde(default = "default_zoom_factor")]
    pub default_zoom_factor: f64,
    #[serde(default)]
    pub custom_user_agent: Option<String>,
    #[serde(default)]
    pub user_agent_presets: Vec<BrowserUserAgentSavedPreset>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_download_directory: Option<String>,
    #[serde(default, skip_serializing_if = "AgentDownloadLimit::is_default")]
    pub agent_download_limit_bytes: AgentDownloadLimit,
}

impl Default for BrowserPreferences {
    fn default() -> Self {
        Self {
            agent_control: true,
            subagent_control: false,
            agent_local_files: false,
            search_engine: default_search_engine(),
            autoplay: default_autoplay(),
            sound: default_sound(),
            ask_where_to_save: true,
            default_zoom_factor: default_zoom_factor(),
            custom_user_agent: None,
            user_agent_presets: Vec::new(),
            agent_download_directory: None,
            agent_download_limit_bytes: AgentDownloadLimit::Default,
        }
    }
}

impl BrowserPreferences {
    fn sanitize(&mut self) {
        if !VALID_SEARCH_ENGINES.contains(&self.search_engine.as_str()) {
            self.search_engine = default_search_engine();
        }
        if !VALID_AUTOPLAY.contains(&self.autoplay.as_str()) {
            self.autoplay = default_autoplay();
        }
        if !VALID_SOUND.contains(&self.sound.as_str()) {
            self.sound = default_sound();
        }
        if !self.default_zoom_factor.is_finite()
            || self.default_zoom_factor < 0.5
            || self.default_zoom_factor > 2.0
        {
            self.default_zoom_factor = default_zoom_factor();
        }
        if let Some(ref ua) = self.custom_user_agent {
            if !is_valid_custom_user_agent(ua) {
                self.custom_user_agent = None;
            }
        }
        self.user_agent_presets = sanitize_user_agent_presets(&self.user_agent_presets);
        if let Some(ref dir) = self.agent_download_directory {
            if dir.is_empty() || dir.len() > MAX_PATH_LEN {
                self.agent_download_directory = None;
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedBrowserStore {
    #[serde(default)]
    pub sessions: Vec<Value>,
    #[serde(default)]
    pub history: Vec<Value>,
    #[serde(default)]
    pub preferences: BrowserPreferences,
    #[serde(default = "default_downloads_access")]
    pub downloads_access: String,
    #[serde(default)]
    pub sites: HashMap<String, Value>,
    #[serde(default)]
    pub downloads: Vec<Value>,
}

impl Default for PersistedBrowserStore {
    fn default() -> Self {
        Self {
            sessions: Vec::new(),
            history: Vec::new(),
            preferences: BrowserPreferences::default(),
            downloads_access: default_downloads_access(),
            sites: HashMap::new(),
            downloads: Vec::new(),
        }
    }
}

impl PersistedBrowserStore {
    fn sanitize(&mut self) {
        self.preferences.sanitize();
        if !matches!(
            self.downloads_access.as_str(),
            "unknown" | "granted" | "denied"
        ) {
            self.downloads_access = default_downloads_access();
        }
        self.history.truncate(MAX_HISTORY_ITEMS);
        let mut normalized_sites = HashMap::new();
        for (key, value) in std::mem::take(&mut self.sites) {
            let origin = normalize_site_origin(&key).unwrap_or(key);
            let normalized = normalize_site_value(&origin, Some(&value));
            normalized_sites.insert(origin, normalized);
        }
        self.sites = normalized_sites;
    }
}

pub struct BrowserCompatManager {
    file_path: PathBuf,
    store: Mutex<PersistedBrowserStore>,
    states: Mutex<HashMap<String, Value>>,
}

pub fn empty_browser_state() -> Value {
    json!({
        "url": "",
        "title": "",
        "loading": false,
        "canGoBack": false,
        "canGoForward": false
    })
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn has_control_char(value: &str) -> bool {
    value.bytes().any(|b| b <= 0x1F || b == 0x7F)
}

fn is_valid_custom_user_agent(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= MAX_CUSTOM_UA_LEN
        && !has_control_char(value)
        && value.bytes().any(|b| b > 0x20 && b != 0x7F)
}

fn is_valid_preset_name(value: &str) -> bool {
    if value.is_empty() || value.len() > MAX_PRESET_NAME_LEN || has_control_char(value) {
        return false;
    }
    let bytes = value.as_bytes();
    bytes.first().is_some_and(|&b| b > 0x20 && b != 0x7F)
        && bytes.last().is_some_and(|&b| b > 0x20 && b != 0x7F)
}

fn sanitize_user_agent_presets(
    input: &[BrowserUserAgentSavedPreset],
) -> Vec<BrowserUserAgentSavedPreset> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for preset in input {
        if out.len() >= MAX_SAVED_PRESETS {
            break;
        }
        if !is_valid_preset_name(&preset.name) || !is_valid_custom_user_agent(&preset.value) {
            continue;
        }
        let key = preset.name.trim().to_ascii_lowercase();
        if seen.insert(key) {
            out.push(preset.clone());
        }
    }
    out
}

pub fn normalize_site_origin(raw: &str) -> Option<String> {
    let parsed = url::Url::parse(raw).ok()?;
    if matches!(parsed.scheme(), "http" | "https") {
        let origin = parsed.origin().ascii_serialization();
        if origin != "null" {
            return Some(origin);
        }
    }
    None
}

fn normalize_site_value(origin: &str, existing: Option<&Value>) -> Value {
    let last_visited_at = existing
        .and_then(|v| v.get("lastVisitedAt"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let cookie_count = existing
        .and_then(|v| v.get("cookieCount"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);

    let mut permissions = Map::new();
    if let Some(existing_perms) = existing
        .and_then(|v| v.get("permissions"))
        .and_then(|v| v.as_object())
    {
        for (k, v) in existing_perms {
            if VALID_SITE_PERMISSIONS.contains(&k.as_str()) {
                if let Some(setting) = v.as_str() {
                    if VALID_SITE_SETTINGS.contains(&setting) {
                        permissions.insert(k.clone(), Value::String(setting.to_string()));
                    }
                }
            }
        }
    }

    let autoplay = existing
        .and_then(|v| v.get("autoplay"))
        .and_then(|v| v.as_str())
        .filter(|s| VALID_SITE_AUTOPLAY.contains(s))
        .unwrap_or("default");

    let sound = existing
        .and_then(|v| v.get("sound"))
        .and_then(|v| v.as_str())
        .filter(|s| VALID_SITE_SOUND.contains(s))
        .unwrap_or("default");

    json!({
        "origin": origin,
        "lastVisitedAt": last_visited_at,
        "permissions": Value::Object(permissions),
        "autoplay": autoplay,
        "sound": sound,
        "cookieCount": cookie_count
    })
}

fn default_downloads_directory() -> PathBuf {
    dirs::download_dir()
        .or_else(|| dirs::home_dir().map(|home| home.join("Downloads")))
        .unwrap_or_else(|| PathBuf::from("."))
}

fn fallback_downloads_directory() -> PathBuf {
    let base = std::env::var_os("KIMI_CODE_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            dirs::home_dir()
                .unwrap_or_else(|| PathBuf::from("."))
                .join(".kimi-code")
        });
    base.join("browser").join("downloads")
}

fn resolve_agent_download_location(store: &PersistedBrowserStore) -> Value {
    if let Some(ref custom) = store.preferences.agent_download_directory {
        return json!({
            "path": custom,
            "custom": true,
            "fallback": false,
            "access": store.downloads_access
        });
    }
    if store.downloads_access == "denied" {
        return json!({
            "path": fallback_downloads_directory().to_string_lossy().into_owned(),
            "custom": false,
            "fallback": true,
            "access": "denied"
        });
    }
    json!({
        "path": default_downloads_directory().to_string_lossy().into_owned(),
        "custom": false,
        "fallback": false,
        "access": store.downloads_access
    })
}

pub fn probe_directory_write_access(directory: &Path) -> &'static str {
    if let Err(err) = fs::read_dir(directory) {
        return if err.kind() == std::io::ErrorKind::PermissionDenied {
            "denied"
        } else {
            "granted"
        };
    }
    let probe = directory.join(format!(".kimi-code-write-probe-{}", uuid::Uuid::new_v4()));
    match fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
    {
        Ok(_) => {
            let _ = fs::remove_file(&probe);
            "granted"
        }
        Err(err) => {
            if err.kind() == std::io::ErrorKind::PermissionDenied {
                "denied"
            } else {
                "granted"
            }
        }
    }
}

fn snapshot_from_store(store: &PersistedBrowserStore) -> Value {
    json!({
        "history": store.history,
        "preferences": store.preferences,
        "defaultUserAgent": DEFAULT_BROWSER_USER_AGENT,
        "agentDownloads": resolve_agent_download_location(store)
    })
}

impl BrowserCompatManager {
    pub fn new(file_path: PathBuf) -> Self {
        let mut loaded = fs::read_to_string(&file_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<PersistedBrowserStore>(&raw).ok())
            .unwrap_or_default();
        loaded.sanitize();
        Self {
            file_path,
            store: Mutex::new(loaded),
            states: Mutex::new(HashMap::new()),
        }
    }

    fn persist_locked(path: &Path, store: &PersistedBrowserStore) {
        let _ = atomic_write_json(path, store);
    }

    pub fn get_sessions(&self) -> Vec<Value> {
        self.store
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .sessions
            .clone()
    }

    pub fn save_sessions(&self, sessions: Vec<Value>) {
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        guard.sessions = sessions;
        Self::persist_locked(&self.file_path, &guard);
    }

    pub fn get_preferences(&self) -> BrowserPreferences {
        self.store
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .preferences
            .clone()
    }

    pub fn set_state(&self, browser_id: &str, state: Value) {
        self.states
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(browser_id.to_string(), state);
    }

    pub fn record_visit(&self, url: &str, title: &str) {
        let Some(origin) = normalize_site_origin(url) else {
            return;
        };
        let now = now_unix_ms();
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        let mut site = normalize_site_value(&origin, guard.sites.get(&origin));
        if let Some(obj) = site.as_object_mut() {
            obj.insert("lastVisitedAt".to_string(), json!(now));
        }
        guard.sites.insert(origin, site);
        let display_title = if title.trim().is_empty() { url } else { title };
        // Deduplicate immediate consecutive identical URL visit by refreshing title/timestamp
        if let Some(first) = guard.history.first_mut() {
            if first.get("url").and_then(|v| v.as_str()) == Some(url) {
                if let Some(obj) = first.as_object_mut() {
                    obj.insert("title".to_string(), Value::String(display_title.to_string()));
                    obj.insert("visitedAt".to_string(), json!(now));
                }
                Self::persist_locked(&self.file_path, &guard);
                return;
            }
        }
        guard.history.insert(
            0,
            json!({
                "id": format!("history-{now}-{}", uuid::Uuid::new_v4()),
                "url": url,
                "title": display_title,
                "visitedAt": now
            }),
        );
        guard.history.truncate(MAX_HISTORY_ITEMS);
        Self::persist_locked(&self.file_path, &guard);
    }

    pub fn get_state(&self, browser_id: &str) -> Value {
        self.states
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(browser_id)
            .cloned()
            .unwrap_or_else(empty_browser_state)
    }

    pub fn navigate(&self, browser_id: &str, address: &str) -> Value {
        let normalized = if address.contains("://") {
            address.to_string()
        } else {
            format!("https://{address}")
        };
        let mut state = self.get_state(browser_id);
        if let Some(obj) = state.as_object_mut() {
            obj.insert("url".to_string(), Value::String(normalized.clone()));
            obj.insert("title".to_string(), Value::String(normalized.clone()));
            obj.insert("loading".to_string(), Value::Bool(false));
        }
        self.states
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(browser_id.to_string(), state.clone());

        if let Some(origin) = normalize_site_origin(&normalized) {
            let now = now_unix_ms();
            let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
            let mut site = normalize_site_value(&origin, guard.sites.get(&origin));
            if let Some(obj) = site.as_object_mut() {
                obj.insert("lastVisitedAt".to_string(), json!(now));
            }
            guard.sites.insert(origin, site);
            guard.history.insert(
                0,
                json!({
                    "id": format!("history-{now}-{}", uuid::Uuid::new_v4()),
                    "url": normalized,
                    "title": normalized,
                    "visitedAt": now
                }),
            );
            guard.history.truncate(MAX_HISTORY_ITEMS);
            Self::persist_locked(&self.file_path, &guard);
        }
        state
    }

    pub fn clone_state(&self, source_id: &str, target_id: &str) -> Value {
        let state = self.get_state(source_id);
        self.states
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(target_id.to_string(), state.clone());
        state
    }

    pub fn close(&self, browser_id: &str) {
        self.states
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(browser_id);
    }

    pub fn get_data_snapshot(&self) -> Value {
        let guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        snapshot_from_store(&guard)
    }

    pub fn current_agent_download_path(&self) -> String {
        let guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        resolve_agent_download_location(&guard)
            .get("path")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string()
    }

    pub fn set_agent_download_directory(&self, directory: String) -> Value {
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        if !directory.is_empty() && directory.len() <= MAX_PATH_LEN {
            guard.preferences.agent_download_directory = Some(directory);
            Self::persist_locked(&self.file_path, &guard);
        }
        snapshot_from_store(&guard)
    }

    pub fn check_downloads_access(&self) -> Value {
        let dir = default_downloads_directory();
        let access = probe_directory_write_access(&dir);
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        guard.downloads_access = access.to_string();
        Self::persist_locked(&self.file_path, &guard);
        snapshot_from_store(&guard)
    }

    pub fn clear_history(&self) -> Value {
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        guard.history.clear();
        guard.sites.retain(|_, site| {
            let has_perms = site
                .get("permissions")
                .and_then(|v| v.as_object())
                .is_some_and(|m| !m.is_empty());
            let has_autoplay = site
                .get("autoplay")
                .and_then(|v| v.as_str())
                .is_some_and(|s| s != "default");
            let has_sound = site
                .get("sound")
                .and_then(|v| v.as_str())
                .is_some_and(|s| s != "default");
            has_perms || has_autoplay || has_sound
        });
        for site in guard.sites.values_mut() {
            if let Some(obj) = site.as_object_mut() {
                obj.insert("lastVisitedAt".to_string(), json!(0));
            }
        }
        Self::persist_locked(&self.file_path, &guard);
        snapshot_from_store(&guard)
    }

    pub fn update_preferences(&self, patch: Value) -> Value {
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(src) = patch.as_object() {
            if let Some(v) = src.get("agentControl").and_then(|v| v.as_bool()) {
                guard.preferences.agent_control = v;
            }
            if let Some(v) = src.get("subagentControl").and_then(|v| v.as_bool()) {
                guard.preferences.subagent_control = v;
            }
            if let Some(v) = src.get("agentLocalFiles").and_then(|v| v.as_bool()) {
                guard.preferences.agent_local_files = v;
            }
            if let Some(v) = src.get("searchEngine").and_then(|v| v.as_str()) {
                if VALID_SEARCH_ENGINES.contains(&v) {
                    guard.preferences.search_engine = v.to_string();
                }
            }
            if let Some(v) = src.get("autoplay").and_then(|v| v.as_str()) {
                if VALID_AUTOPLAY.contains(&v) {
                    guard.preferences.autoplay = v.to_string();
                }
            }
            if let Some(v) = src.get("sound").and_then(|v| v.as_str()) {
                if VALID_SOUND.contains(&v) {
                    guard.preferences.sound = v.to_string();
                }
            }
            if let Some(v) = src.get("askWhereToSave").and_then(|v| v.as_bool()) {
                guard.preferences.ask_where_to_save = v;
            }
            if let Some(v) = src.get("defaultZoomFactor").and_then(|v| v.as_f64()) {
                if v.is_finite() && (0.5..=2.0).contains(&v) {
                    guard.preferences.default_zoom_factor = v;
                }
            }
            if let Some(v) = src.get("customUserAgent") {
                match v {
                    Value::Null => guard.preferences.custom_user_agent = None,
                    Value::String(s) if is_valid_custom_user_agent(s) => {
                        guard.preferences.custom_user_agent = Some(s.clone());
                    }
                    _ => {}
                }
            }
            if let Some(v) = src.get("userAgentPresets") {
                if let Ok(parsed) =
                    serde_json::from_value::<Vec<BrowserUserAgentSavedPreset>>(v.clone())
                {
                    let sanitized = sanitize_user_agent_presets(&parsed);
                    if sanitized.len() == parsed.len() {
                        guard.preferences.user_agent_presets = sanitized;
                    }
                }
            }
            if let Some(v) = src.get("agentDownloadDirectory") {
                match v {
                    Value::Null => guard.preferences.agent_download_directory = None,
                    Value::String(s) if !s.is_empty() && s.len() <= MAX_PATH_LEN => {
                        guard.preferences.agent_download_directory = Some(s.clone());
                    }
                    _ => {}
                }
            }
            if let Some(v) = src.get("agentDownloadLimitBytes") {
                match v {
                    Value::Null => {
                        guard.preferences.agent_download_limit_bytes =
                            AgentDownloadLimit::Unlimited;
                    }
                    Value::Number(n) => {
                        if let Some(bytes) = n.as_u64() {
                            if (1..=MAX_SAFE_INTEGER).contains(&bytes) {
                                guard.preferences.agent_download_limit_bytes =
                                    AgentDownloadLimit::Bytes(bytes);
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        guard.preferences.sanitize();
        Self::persist_locked(&self.file_path, &guard);
        snapshot_from_store(&guard)
    }

    pub fn get_sites(&self) -> Vec<Value> {
        let guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .sites
            .iter()
            .map(|(origin, site)| normalize_site_value(origin, Some(site)))
            .collect()
    }

    pub fn get_site(&self, raw_origin: &str) -> Value {
        let origin = normalize_site_origin(raw_origin).unwrap_or_else(|| raw_origin.to_string());
        let guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        normalize_site_value(&origin, guard.sites.get(&origin))
    }

    pub fn set_site_field(&self, raw_origin: &str, field: &str, value: Value) -> Value {
        let origin = normalize_site_origin(raw_origin).unwrap_or_else(|| raw_origin.to_string());
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        let mut entry = normalize_site_value(&origin, guard.sites.get(&origin));
        let valid = match (field, value.as_str()) {
            ("autoplay", Some(s)) => VALID_SITE_AUTOPLAY.contains(&s),
            ("sound", Some(s)) => VALID_SITE_SOUND.contains(&s),
            _ => false,
        };
        if valid {
            if let Some(obj) = entry.as_object_mut() {
                obj.insert(field.to_string(), value);
            }
            guard.sites.insert(origin, entry.clone());
            Self::persist_locked(&self.file_path, &guard);
        }
        entry
    }

    pub fn set_site_permission(&self, raw_origin: &str, permission: &str, setting: &str) -> Value {
        let origin = normalize_site_origin(raw_origin).unwrap_or_else(|| raw_origin.to_string());
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        let mut entry = normalize_site_value(&origin, guard.sites.get(&origin));
        if VALID_SITE_PERMISSIONS.contains(&permission) && VALID_SITE_SETTINGS.contains(&setting) {
            if let Some(perms) = entry.get_mut("permissions").and_then(|v| v.as_object_mut()) {
                perms.insert(permission.to_string(), Value::String(setting.to_string()));
            }
            guard.sites.insert(origin, entry.clone());
            Self::persist_locked(&self.file_path, &guard);
        }
        entry
    }

    pub fn clear_site_data(&self, raw_origin: &str) -> Value {
        let origin = normalize_site_origin(raw_origin).unwrap_or_else(|| raw_origin.to_string());
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        guard.sites.remove(&origin);
        Self::persist_locked(&self.file_path, &guard);
        normalize_site_value(&origin, None)
    }

    pub fn get_downloads(&self) -> Vec<Value> {
        self.store
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .downloads
            .clone()
    }

    pub fn clear_downloads(&self) -> Value {
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        guard.downloads.clear();
        Self::persist_locked(&self.file_path, &guard);
        snapshot_from_store(&guard)
    }

    pub fn remove_download(&self, id: &str) -> bool {
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        let before = guard.downloads.len();
        guard
            .downloads
            .retain(|item| item.get("id").and_then(|v| v.as_str()) != Some(id));
        let changed = guard.downloads.len() != before;
        if changed {
            Self::persist_locked(&self.file_path, &guard);
        }
        changed
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn persists_browser_sessions_and_site_permissions() {
        let dir = tempdir().expect("tempdir");
        let path = dir.path().join("browser.json");
        let mgr = BrowserCompatManager::new(path.clone());
        mgr.save_sessions(vec![json!({"id": "b1", "url": "https://kimi.com"})]);
        let site = mgr.set_site_permission("https://kimi.com/chat", "notifications", "allow");
        assert_eq!(site["origin"], "https://kimi.com");
        assert_eq!(site["permissions"]["notifications"], "allow");
        assert_eq!(site["cookieCount"], 0);
        assert_eq!(site["lastVisitedAt"], 0);

        let reloaded = BrowserCompatManager::new(path);
        assert_eq!(reloaded.get_sessions().len(), 1);
        assert_eq!(
            reloaded.get_site("https://kimi.com")["permissions"]["notifications"],
            "allow"
        );
    }

    #[test]
    fn migrates_legacy_browser_store_and_roundtrips_preferences() {
        let dir = tempdir().expect("tempdir");
        let path = dir.path().join("browser.json");
        fs::write(
            &path,
            r#"{
                "sessions": [],
                "preferences": {
                    "allowLocalPages": false,
                    "agentDownloadDirectory": null,
                    "agentDownloadsAccess": "prompt"
                },
                "sites": {
                    "https://kimi.com": {
                        "origin": "https://kimi.com",
                        "permissions": { "notifications": "allow" },
                        "autoplay": "default",
                        "sound": "default"
                    }
                },
                "downloads": []
            }"#,
        )
        .expect("write legacy store");

        let mgr = BrowserCompatManager::new(path.clone());
        let snap = mgr.get_data_snapshot();
        assert!(snap["history"].is_array());
        assert_eq!(snap["defaultUserAgent"], DEFAULT_BROWSER_USER_AGENT);
        assert_eq!(snap["preferences"]["agentControl"], true);
        assert_eq!(snap["preferences"]["searchEngine"], "google");
        assert_eq!(snap["preferences"]["autoplay"], "block");
        assert_eq!(snap["preferences"]["sound"], "muted");
        assert_eq!(snap["preferences"]["defaultZoomFactor"], 1.0);
        assert!(snap["preferences"]["customUserAgent"].is_null());
        assert_eq!(snap["preferences"]["userAgentPresets"], json!([]));
        assert!(snap["preferences"].get("agentDownloadDirectory").is_none());
        assert!(snap["agentDownloads"]["path"].is_string());

        let updated = mgr.update_preferences(json!({
            "searchEngine": "bing",
            "autoplay": "allow",
            "sound": "on",
            "defaultZoomFactor": 1.25,
            "customUserAgent": "CustomAgent/1.0",
            "userAgentPresets": [{ "name": "Work", "value": "WorkAgent/2.0" }],
            "agentDownloadLimitBytes": null
        }));
        assert_eq!(updated["preferences"]["searchEngine"], "bing");
        assert_eq!(updated["preferences"]["autoplay"], "allow");
        assert_eq!(updated["preferences"]["sound"], "on");
        assert_eq!(updated["preferences"]["defaultZoomFactor"], 1.25);
        assert_eq!(updated["preferences"]["customUserAgent"], "CustomAgent/1.0");
        assert_eq!(updated["preferences"]["userAgentPresets"][0]["name"], "Work");
        assert!(updated["preferences"]["agentDownloadLimitBytes"].is_null());

        let reloaded = BrowserCompatManager::new(path);
        let snap2 = reloaded.get_data_snapshot();
        assert_eq!(snap2["preferences"]["searchEngine"], "bing");
        assert_eq!(snap2["preferences"]["customUserAgent"], "CustomAgent/1.0");
        assert!(snap2["preferences"]["agentDownloadLimitBytes"].is_null());

        let with_dir = reloaded.set_agent_download_directory("C:\\Temp\\Downloads".to_string());
        assert_eq!(with_dir["agentDownloads"]["custom"], true);
        assert_eq!(with_dir["agentDownloads"]["path"], "C:\\Temp\\Downloads");

        let reset_dir = reloaded.update_preferences(json!({ "agentDownloadDirectory": null }));
        assert_eq!(reset_dir["agentDownloads"]["custom"], false);
        assert!(reset_dir["preferences"].get("agentDownloadDirectory").is_none());
    }

    #[test]
    fn clear_history_clears_entries_and_preserves_customized_sites() {
        let dir = tempdir().expect("tempdir");
        let path = dir.path().join("browser.json");
        let mgr = BrowserCompatManager::new(path);
        mgr.navigate("b1", "https://example.com/page");
        mgr.navigate("b1", "https://kimi.com/docs");
        mgr.set_site_permission("https://kimi.com", "camera", "allow");

        assert_eq!(mgr.get_data_snapshot()["history"].as_array().unwrap().len(), 2);
        let cleared = mgr.clear_history();
        assert_eq!(cleared["history"].as_array().unwrap().len(), 0);
        let sites = mgr.get_sites();
        assert_eq!(sites.len(), 1);
        assert_eq!(sites[0]["origin"], "https://kimi.com");
        assert_eq!(sites[0]["lastVisitedAt"], 0);
    }
}
