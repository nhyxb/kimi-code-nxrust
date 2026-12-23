use crate::state::atomic_write_json;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedBrowserStore {
    pub sessions: Vec<Value>,
    pub preferences: Value,
    pub sites: HashMap<String, Value>,
    pub downloads: Vec<Value>,
}

impl Default for PersistedBrowserStore {
    fn default() -> Self {
        Self {
            sessions: Vec::new(),
            preferences: json!({
                "allowLocalPages": false,
                "agentDownloadDirectory": null,
                "agentDownloadsAccess": "prompt"
            }),
            sites: HashMap::new(),
            downloads: Vec::new(),
        }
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
        "canGoForward": false,
        "zoomLevel": 0,
        "deviceMode": { "enabled": false },
        "favicon": null,
        "error": null
    })
}

impl BrowserCompatManager {
    pub fn new(file_path: PathBuf) -> Self {
        let loaded = fs::read_to_string(&file_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<PersistedBrowserStore>(&raw).ok())
            .unwrap_or_default();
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
            obj.insert("title".to_string(), Value::String(normalized));
            obj.insert("loading".to_string(), Value::Bool(false));
        }
        self.states
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(browser_id.to_string(), state.clone());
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
        json!({
            "preferences": guard.preferences,
            "historyCount": 0,
            "downloadCount": guard.downloads.len(),
            "siteCount": guard.sites.len()
        })
    }

    pub fn update_preferences(&self, patch: Value) -> Value {
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        if let (Some(dst), Some(src)) = (guard.preferences.as_object_mut(), patch.as_object()) {
            for (k, v) in src {
                dst.insert(k.clone(), v.clone());
            }
        }
        Self::persist_locked(&self.file_path, &guard);
        json!({
            "preferences": guard.preferences,
            "historyCount": 0,
            "downloadCount": guard.downloads.len(),
            "siteCount": guard.sites.len()
        })
    }

    pub fn get_sites(&self) -> Vec<Value> {
        self.store
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .sites
            .values()
            .cloned()
            .collect()
    }

    pub fn get_site(&self, origin: &str) -> Value {
        let guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        guard.sites.get(origin).cloned().unwrap_or_else(|| {
            json!({
                "origin": origin,
                "permissions": {},
                "autoplay": "default",
                "sound": "default"
            })
        })
    }

    pub fn set_site_field(&self, origin: &str, field: &str, value: Value) -> Value {
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        let entry = guard.sites.entry(origin.to_string()).or_insert_with(|| {
            json!({
                "origin": origin,
                "permissions": {},
                "autoplay": "default",
                "sound": "default"
            })
        });
        if let Some(obj) = entry.as_object_mut() {
            obj.insert(field.to_string(), value);
        }
        let cloned = entry.clone();
        Self::persist_locked(&self.file_path, &guard);
        cloned
    }

    pub fn set_site_permission(&self, origin: &str, permission: &str, setting: &str) -> Value {
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        let entry = guard.sites.entry(origin.to_string()).or_insert_with(|| {
            json!({
                "origin": origin,
                "permissions": {},
                "autoplay": "default",
                "sound": "default"
            })
        });
        if let Some(perms) = entry.get_mut("permissions").and_then(|v| v.as_object_mut()) {
            perms.insert(permission.to_string(), Value::String(setting.to_string()));
        }
        let cloned = entry.clone();
        Self::persist_locked(&self.file_path, &guard);
        cloned
    }

    pub fn clear_site_data(&self, origin: &str) -> Value {
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        guard.sites.remove(origin);
        Self::persist_locked(&self.file_path, &guard);
        json!({
            "origin": origin,
            "permissions": {},
            "autoplay": "default",
            "sound": "default"
        })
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
        json!({
            "preferences": guard.preferences,
            "historyCount": 0,
            "downloadCount": 0,
            "siteCount": guard.sites.len()
        })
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
        let site = mgr.set_site_permission("https://kimi.com", "notifications", "allow");
        assert_eq!(site["permissions"]["notifications"], "allow");

        let reloaded = BrowserCompatManager::new(path);
        assert_eq!(reloaded.get_sessions().len(), 1);
        assert_eq!(
            reloaded.get_site("https://kimi.com")["permissions"]["notifications"],
            "allow"
        );
    }
}
