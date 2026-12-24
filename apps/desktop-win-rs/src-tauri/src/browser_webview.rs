use crate::browser_compat::BrowserCompatManager;
use crate::deep_link::is_safe_external_url;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, WebviewUrl};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

const ZOOM_STEPS: &[f64] = &[
    0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0,
];

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserBoundsInput {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl BrowserBoundsInput {
    pub fn sanitized(self) -> Self {
        let clamp_coord = |v: f64| if v.is_finite() { v.clamp(-16_384.0, 16_384.0) } else { 0.0 };
        let clamp_dim = |v: f64| if v.is_finite() { v.clamp(0.0, 16_384.0) } else { 0.0 };
        Self {
            x: clamp_coord(self.x),
            y: clamp_coord(self.y),
            width: clamp_dim(self.width),
            height: clamp_dim(self.height),
        }
    }

    pub fn is_non_empty(self) -> bool {
        self.width >= 2.0 && self.height >= 2.0
    }
}

#[derive(Debug, Clone)]
struct BrowserViewEntry {
    label: String,
    url: String,
    title: String,
    loading: bool,
    can_go_back: bool,
    can_go_forward: bool,
    zoom_factor: f64,
    muted: bool,
    emulate_focus: bool,
    device: Option<Value>,
    error: Option<String>,
    bounds: BrowserBoundsInput,
    visible: bool,
    occluded: bool,
    webview_created: bool,
}

impl BrowserViewEntry {
    fn new(browser_id: &str, default_zoom: f64, default_muted: bool) -> Self {
        Self {
            label: browser_webview_label(browser_id),
            url: String::new(),
            title: String::new(),
            loading: false,
            can_go_back: false,
            can_go_forward: false,
            zoom_factor: default_zoom.clamp(0.25, 5.0),
            muted: default_muted,
            emulate_focus: false,
            device: None,
            error: None,
            bounds: BrowserBoundsInput::default(),
            visible: false,
            occluded: false,
            webview_created: false,
        }
    }

    fn to_state_json(&self) -> Value {
        let mut obj = serde_json::Map::new();
        obj.insert("url".to_string(), Value::String(self.url.clone()));
        obj.insert("title".to_string(), Value::String(self.title.clone()));
        obj.insert("loading".to_string(), Value::Bool(self.loading));
        obj.insert("canGoBack".to_string(), Value::Bool(self.can_go_back));
        obj.insert("canGoForward".to_string(), Value::Bool(self.can_go_forward));
        obj.insert("zoomFactor".to_string(), json!(self.zoom_factor));
        obj.insert("muted".to_string(), Value::Bool(self.muted));
        obj.insert("emulateFocus".to_string(), Value::Bool(self.emulate_focus));
        obj.insert(
            "renderable".to_string(),
            Value::Bool(self.webview_created && self.error.is_none()),
        );
        if let Some(ref dev) = self.device {
            obj.insert("device".to_string(), dev.clone());
        }
        if let Some(ref err) = self.error {
            obj.insert("error".to_string(), Value::String(err.clone()));
        }
        Value::Object(obj)
    }

    fn should_show(&self, global_occluded: bool) -> bool {
        self.webview_created
            && self.visible
            && !self.occluded
            && !global_occluded
            && self.bounds.is_non_empty()
    }
}

pub fn browser_webview_label(browser_id: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in browser_id.as_bytes() {
        hash ^= u64::from(*b);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    let mut prefix = String::with_capacity(browser_id.len().min(24));
    for ch in browser_id.chars().take(24) {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            prefix.push(ch);
        } else {
            prefix.push('-');
        }
    }
    format!("kbv-{prefix}-{hash:016x}")
}

pub fn build_device_state(request: &Value, viewport: BrowserBoundsInput) -> Value {
    let profile_id = request
        .get("profileId")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("responsive");
    let orientation = request
        .get("orientation")
        .and_then(|v| v.as_str())
        .filter(|s| matches!(*s, "portrait" | "landscape"))
        .unwrap_or("portrait");
    let width = request
        .get("width")
        .and_then(|v| v.as_f64())
        .filter(|v| v.is_finite() && *v >= 160.0)
        .unwrap_or(393.0)
        .round();
    let height = request
        .get("height")
        .and_then(|v| v.as_f64())
        .filter(|v| v.is_finite() && *v >= 160.0)
        .unwrap_or(852.0)
        .round();
    let scale_mode = request
        .get("scaleMode")
        .and_then(|v| v.as_str())
        .filter(|s| matches!(*s, "fit" | "manual"))
        .unwrap_or("fit");
    let dpr = request
        .get("deviceScaleFactor")
        .and_then(|v| v.as_f64())
        .filter(|v| v.is_finite() && (1.0..=4.0).contains(v))
        .unwrap_or(2.0);
    let mobile = request
        .get("mobile")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let touch = request
        .get("touch")
        .and_then(|v| v.as_bool())
        .unwrap_or(mobile);
    let avail_w = (viewport.width - 24.0).max(160.0);
    let avail_h = (viewport.height - 24.0).max(160.0);
    let max_display_scale = (avail_w / width).min(avail_h / height).clamp(0.1, 2.0);
    let requested_scale = request
        .get("requestedScale")
        .and_then(|v| v.as_f64())
        .filter(|v| v.is_finite() && *v > 0.0)
        .unwrap_or(1.0)
        .clamp(0.1, 2.0);
    let display_scale = if scale_mode == "fit" {
        max_display_scale.min(1.0)
    } else {
        requested_scale.min(max_display_scale)
    };
    json!({
        "profileId": profile_id,
        "orientation": orientation,
        "width": width,
        "height": height,
        "deviceScaleFactor": dpr,
        "mobile": mobile,
        "touch": touch,
        "scaleMode": scale_mode,
        "requestedScale": requested_scale,
        "displayScale": display_scale,
        "maxDisplayScale": max_display_scale
    })
}

fn is_disallowed_internal_host(url: &url::Url) -> bool {
    url.host_str()
        .is_some_and(|h| h.eq_ignore_ascii_case("tauri.localhost"))
}

pub fn step_zoom_factor(current: f64, action: &str) -> f64 {
    let cur = if current.is_finite() {
        current.clamp(0.25, 5.0)
    } else {
        1.0
    };
    match action {
        "reset" => 1.0,
        "in" => ZOOM_STEPS
            .iter()
            .copied()
            .find(|&step| step > cur + 0.005)
            .unwrap_or(5.0),
        "out" => ZOOM_STEPS
            .iter()
            .rev()
            .copied()
            .find(|&step| step < cur - 0.005)
            .unwrap_or(0.25),
        _ => cur,
    }
}

pub fn resolve_navigation_url(raw_address: &str, search_engine: &str) -> Result<url::Url, String> {
    let trimmed = raw_address.trim();
    if trimmed.is_empty() {
        return Err("address is empty".to_string());
    }

    let lower = trimmed.to_ascii_lowercase();
    if lower == "about:blank" {
        return url::Url::parse("about:blank").map_err(|e| e.to_string());
    }

    // Explicitly block unsafe non-web schemes
    for forbidden in ["javascript:", "data:", "vbscript:", "file:", "blob:"] {
        if lower.starts_with(forbidden) {
            return Err(format!("unsupported URL scheme: {forbidden}"));
        }
    }

    if let Ok(parsed) = url::Url::parse(trimmed) {
        if matches!(parsed.scheme(), "http" | "https") {
            return Ok(parsed);
        }
        // Handle host:port like localhost:3000 or 127.0.0.1:8080 where Url::parse treats host as scheme
        let looks_like_host_port = !trimmed.contains("://")
            && !trimmed.contains(char::is_whitespace)
            && trimmed
                .split('/')
                .next()
                .is_some_and(|authority| {
                    authority.rsplit_once(':').is_some_and(|(host, port)| {
                        !host.is_empty() && !port.is_empty() && port.chars().all(|c| c.is_ascii_digit())
                    })
                });
        if looks_like_host_port {
            let candidate = format!("http://{trimmed}");
            if let Ok(http_url) = url::Url::parse(&candidate) {
                return Ok(http_url);
            }
        }
        return Err(format!("unsupported URL scheme: {}", parsed.scheme()));
    }

    let no_whitespace = !trimmed.contains(char::is_whitespace);
    let first_seg = trimmed.split('/').next().unwrap_or("");
    let looks_like_local = first_seg.eq_ignore_ascii_case("localhost")
        || first_seg.starts_with("localhost:")
        || first_seg.starts_with("127.0.0.1")
        || first_seg.starts_with("[::1]");
    let looks_like_domain = no_whitespace
        && (looks_like_local
            || (first_seg.contains('.')
                && !first_seg.starts_with('.')
                && !first_seg.ends_with('.')));

    if looks_like_domain {
        let scheme = if looks_like_local { "http" } else { "https" };
        if let Ok(parsed) = url::Url::parse(&format!("{scheme}://{trimmed}")) {
            return Ok(parsed);
        }
    }

    let query: String = url::form_urlencoded::byte_serialize(trimmed.as_bytes()).collect();
    let search_url = match search_engine {
        "bing" => format!("https://www.bing.com/search?q={query}"),
        "duckduckgo" => format!("https://duckduckgo.com/?q={query}"),
        "baidu" => format!("https://www.baidu.com/s?wd={query}"),
        _ => format!("https://www.google.com/search?q={query}"),
    };
    url::Url::parse(&search_url).map_err(|e| e.to_string())
}

pub struct BrowserWebviewHost {
    compat: Arc<BrowserCompatManager>,
    profile_dir: std::path::PathBuf,
    views: Mutex<HashMap<String, BrowserViewEntry>>,
    global_occluded: Mutex<bool>,
}

impl BrowserWebviewHost {
    pub fn new(compat: Arc<BrowserCompatManager>, profile_dir: std::path::PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&profile_dir);
        Self {
            compat,
            profile_dir,
            views: Mutex::new(HashMap::new()),
            global_occluded: Mutex::new(false),
        }
    }

    fn emit_state(&self, app: &AppHandle, browser_id: &str, state: &Value) {
        self.compat.set_state(browser_id, state.clone());
        let _ = app.emit(
            "kimi:browser-state",
            json!({
                "browserId": browser_id,
                "state": state
            }),
        );
    }

    fn sync_webview_visibility_and_bounds(&self, app: &AppHandle, entry: &BrowserViewEntry) {
        let Some(webview) = app.get_webview(&entry.label) else {
            return;
        };
        let global_occ = *self
            .global_occluded
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if entry.bounds.is_non_empty() {
            let _ = webview.set_bounds(Rect {
                position: LogicalPosition::new(entry.bounds.x, entry.bounds.y).into(),
                size: LogicalSize::new(entry.bounds.width, entry.bounds.height).into(),
            });
        }
        if entry.should_show(global_occ) {
            let _ = webview.show();
        } else {
            let _ = webview.hide();
        }
    }

    pub fn set_global_occluded(&self, app: &AppHandle, occluded: bool) {
        {
            *self
                .global_occluded
                .lock()
                .unwrap_or_else(|e| e.into_inner()) = occluded;
        }
        let entries: Vec<BrowserViewEntry> = self
            .views
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .values()
            .cloned()
            .collect();
        for entry in entries {
            self.sync_webview_visibility_and_bounds(app, &entry);
        }
    }

    pub fn get_state(&self, browser_id: &str) -> Value {
        if let Some(entry) = self
            .views
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(browser_id)
        {
            return entry.to_state_json();
        }
        self.compat.get_state(browser_id)
    }

    pub fn navigate(
        self: &Arc<Self>,
        app: &AppHandle,
        browser_id: &str,
        address: &str,
    ) -> Result<Value, String> {
        let prefs = self.compat.get_preferences();
        let target_url = match resolve_navigation_url(address, &prefs.search_engine) {
            Ok(u) if !is_disallowed_internal_host(&u) => u,
            Ok(_) => {
                return Err("navigating to internal application origin is disallowed".to_string());
            }
            Err(err) => return Err(err),
        };
        let url_str = target_url.to_string();

        let (label, bounds, zoom, muted, needs_create) = {
            let mut guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            let entry = guard
                .entry(browser_id.to_string())
                .or_insert_with(|| {
                    BrowserViewEntry::new(
                        browser_id,
                        prefs.default_zoom_factor,
                        prefs.sound == "muted",
                    )
                });
            entry.url = url_str.clone();
            if entry.title.is_empty() {
                entry.title = url_str.clone();
            }
            entry.loading = true;
            entry.error = None;
            let needs_create = app.get_webview(&entry.label).is_none();
            (
                entry.label.clone(),
                entry.bounds,
                entry.zoom_factor,
                entry.muted,
                needs_create,
            )
        };

        let nav_result = if needs_create {
            self.create_child_webview(
                app,
                browser_id,
                &label,
                target_url,
                bounds,
                zoom,
                muted,
                prefs.custom_user_agent.as_deref(),
            )
        } else if let Some(webview) = app.get_webview(&label) {
            webview
                .navigate(target_url)
                .map_err(|e| format!("webview navigate failed: {e}"))
        } else {
            Err("embedded WebView2 child view is unavailable".to_string())
        };

        if let Err(err_msg) = nav_result {
            let err_state = {
                let mut guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(entry) = guard.get_mut(browser_id) {
                    entry.loading = false;
                    entry.error = Some(err_msg);
                    entry.to_state_json()
                } else {
                    self.compat.get_state(browser_id)
                }
            };
            self.emit_state(app, browser_id, &err_state);
            return Ok(err_state);
        }

        self.compat.record_visit(&url_str, &url_str);
        // Release self.views lock BEFORE invoking host webview APIs (prevents lock-order inversion)
        let (entry_snap, state) = {
            let guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            match guard.get(browser_id) {
                Some(entry) => (Some(entry.clone()), entry.to_state_json()),
                None => (None, self.compat.get_state(browser_id)),
            }
        };
        if let Some(entry) = entry_snap {
            self.sync_webview_visibility_and_bounds(app, &entry);
        }
        self.emit_state(app, browser_id, &state);
        Ok(state)
    }

    #[allow(clippy::too_many_arguments)]
    fn create_child_webview(
        self: &Arc<Self>,
        app: &AppHandle,
        browser_id: &str,
        label: &str,
        initial_url: url::Url,
        bounds: BrowserBoundsInput,
        zoom_factor: f64,
        muted: bool,
        custom_ua: Option<&str>,
    ) -> Result<(), String> {
        let main_window = app
            .get_window("main")
            .ok_or_else(|| "main window is unavailable".to_string())?;

        let pos = if bounds.is_non_empty() {
            LogicalPosition::new(bounds.x, bounds.y)
        } else {
            LogicalPosition::new(0.0, 0.0)
        };
        let size = if bounds.is_non_empty() {
            LogicalSize::new(bounds.width, bounds.height)
        } else {
            LogicalSize::new(1.0, 1.0)
        };

        let host_nav = Arc::clone(self);
        let app_nav = app.clone();
        let bid_nav = browser_id.to_string();

        let host_load = Arc::clone(self);
        let app_load = app.clone();
        let bid_load = browser_id.to_string();
        let label_load = label.to_string();

        let host_title = Arc::clone(self);
        let app_title = app.clone();
        let bid_title = browser_id.to_string();

        let app_new_win = app.clone();
        let bid_new_win = browser_id.to_string();

        let _ = std::fs::create_dir_all(&self.profile_dir);
        let mut builder = WebviewBuilder::new(label, WebviewUrl::External(initial_url))
            .data_directory(self.profile_dir.clone())
            .auto_resize()
            .on_navigation(move |nav_url| {
                let allowed = matches!(nav_url.scheme(), "http" | "https" | "about")
                    && !is_disallowed_internal_host(nav_url);
                if allowed {
                    let url_string = nav_url.to_string();
                    let next_state = {
                        let mut guard = host_nav.views.lock().unwrap_or_else(|e| e.into_inner());
                        guard.get_mut(&bid_nav).map(|entry| {
                            entry.url = url_string;
                            entry.loading = true;
                            entry.error = None;
                            entry.to_state_json()
                        })
                    };
                    if let Some(state) = next_state {
                        host_nav.emit_state(&app_nav, &bid_nav, &state);
                    }
                }
                allowed
            })
            .on_page_load(move |webview, payload| {
                let url_string = payload.url().to_string();
                let is_finished = matches!(payload.event(), PageLoadEvent::Finished);
                let (can_back, can_forward) = query_history_flags(&webview);
                let next_state = {
                    let mut guard = host_load.views.lock().unwrap_or_else(|e| e.into_inner());
                    guard.get_mut(&bid_load).map(|entry| {
                        entry.url = url_string.clone();
                        entry.loading = !is_finished;
                        if let Some(b) = can_back {
                            entry.can_go_back = b;
                        }
                        if let Some(f) = can_forward {
                            entry.can_go_forward = f;
                        }
                        if entry.title.is_empty() {
                            entry.title = url_string.clone();
                        }
                        (entry.title.clone(), entry.to_state_json())
                    })
                };
                if let Some((title, state)) = next_state {
                    if is_finished {
                        host_load.compat.record_visit(&url_string, &title);
                    }
                    host_load.emit_state(&app_load, &bid_load, &state);
                }
                let _ = &label_load;
            })
            .on_document_title_changed(move |_webview, title| {
                let next_state = {
                    let mut guard = host_title.views.lock().unwrap_or_else(|e| e.into_inner());
                    guard.get_mut(&bid_title).map(|entry| {
                        entry.title = title.clone();
                        (entry.url.clone(), entry.to_state_json())
                    })
                };
                if let Some((url_string, state)) = next_state {
                    if !url_string.is_empty() {
                        host_title.compat.record_visit(&url_string, &title);
                    }
                    host_title.emit_state(&app_title, &bid_title, &state);
                }
            })
            .on_new_window(move |url, _features| {
                let raw = url.to_string();
                if is_safe_external_url(&raw) {
                    let _ = app_new_win.emit(
                        "kimi:browser-open-link-requested",
                        json!({
                            "browserId": bid_new_win,
                            "url": raw,
                            "background": false
                        }),
                    );
                }
                NewWindowResponse::Deny
            });

        if let Some(ua) = custom_ua.filter(|s| !s.trim().is_empty()) {
            builder = builder.user_agent(ua);
        }

        let webview = main_window
            .add_child(builder, pos, size)
            .map_err(|e| format!("failed to create embedded WebView2 child view: {e}"))?;

        let _ = webview.set_zoom(zoom_factor);
        apply_webview_muted(&webview, muted);

        {
            let mut guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(entry) = guard.get_mut(browser_id) {
                entry.webview_created = true;
            }
        }
        Ok(())
    }

    pub fn set_bounds(&self, app: &AppHandle, browser_id: &str, bounds: BrowserBoundsInput) {
        let sanitized = bounds.sanitized();
        let entry_snap = {
            let prefs = self.compat.get_preferences();
            let mut guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            let entry = guard
                .entry(browser_id.to_string())
                .or_insert_with(|| {
                    BrowserViewEntry::new(
                        browser_id,
                        prefs.default_zoom_factor,
                        prefs.sound == "muted",
                    )
                });
            entry.bounds = sanitized;
            entry.clone()
        };
        self.sync_webview_visibility_and_bounds(app, &entry_snap);
    }

    pub fn set_visible(&self, app: &AppHandle, browser_id: &str, visible: bool) {
        let entry_snap = {
            let prefs = self.compat.get_preferences();
            let mut guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            let entry = guard
                .entry(browser_id.to_string())
                .or_insert_with(|| {
                    BrowserViewEntry::new(
                        browser_id,
                        prefs.default_zoom_factor,
                        prefs.sound == "muted",
                    )
                });
            entry.visible = visible;
            entry.clone()
        };
        self.sync_webview_visibility_and_bounds(app, &entry_snap);
    }

    pub fn set_occluded(
        &self,
        app: &AppHandle,
        browser_id: &str,
        occluded: bool,
        preserve_focus: bool,
    ) {
        let entry_snap = {
            let prefs = self.compat.get_preferences();
            let mut guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            let entry = guard
                .entry(browser_id.to_string())
                .or_insert_with(|| {
                    BrowserViewEntry::new(
                        browser_id,
                        prefs.default_zoom_factor,
                        prefs.sound == "muted",
                    )
                });
            entry.occluded = occluded;
            entry.clone()
        };
        self.sync_webview_visibility_and_bounds(app, &entry_snap);
        if occluded && !preserve_focus {
            self.focus_chrome(app);
        }
    }

    pub fn focus_chrome(&self, app: &AppHandle) {
        if let Some(main_webview) = app.get_webview("main") {
            let _ = main_webview.set_focus();
        }
    }

    pub fn go_back(&self, app: &AppHandle, browser_id: &str) -> Value {
        let label = browser_webview_label(browser_id);
        if let Some(webview) = app.get_webview(&label) {
            if !native_go_back(&webview) {
                let _ = webview.eval("window.history.back()");
            }
            self.refresh_history_flags(app, browser_id, &webview);
        }
        self.get_state(browser_id)
    }

    pub fn go_forward(&self, app: &AppHandle, browser_id: &str) -> Value {
        let label = browser_webview_label(browser_id);
        if let Some(webview) = app.get_webview(&label) {
            if !native_go_forward(&webview) {
                let _ = webview.eval("window.history.forward()");
            }
            self.refresh_history_flags(app, browser_id, &webview);
        }
        self.get_state(browser_id)
    }

    pub fn reload(&self, app: &AppHandle, browser_id: &str) -> Value {
        let label = browser_webview_label(browser_id);
        if let Some(webview) = app.get_webview(&label) {
            if !native_reload(&webview) {
                let _ = webview.eval("window.location.reload()");
            }
        }
        self.get_state(browser_id)
    }

    pub fn zoom(&self, app: &AppHandle, browser_id: &str, action: &str) -> Value {
        let (label, next_zoom, state) = {
            let prefs = self.compat.get_preferences();
            let mut guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            let entry = guard
                .entry(browser_id.to_string())
                .or_insert_with(|| {
                    BrowserViewEntry::new(
                        browser_id,
                        prefs.default_zoom_factor,
                        prefs.sound == "muted",
                    )
                });
            entry.zoom_factor = step_zoom_factor(entry.zoom_factor, action);
            (
                entry.label.clone(),
                entry.zoom_factor,
                entry.to_state_json(),
            )
        };
        if let Some(webview) = app.get_webview(&label) {
            let _ = webview.set_zoom(next_zoom);
        }
        self.emit_state(app, browser_id, &state);
        state
    }

    pub fn find(
        &self,
        app: &AppHandle,
        browser_id: &str,
        text: &str,
        forward: bool,
        _find_next: bool,
    ) {
        let label = browser_webview_label(browser_id);
        if let Some(webview) = app.get_webview(&label) {
            let encoded = serde_json::to_string(text).unwrap_or_else(|_| "\"\"".to_string());
            let backwards = if forward { "false" } else { "true" };
            let script = format!("window.find({encoded}, false, {backwards}, true, false, false, false);");
            let _ = webview.eval(&script);
        }
    }

    pub fn stop_find(&self, app: &AppHandle, browser_id: &str) {
        let label = browser_webview_label(browser_id);
        if let Some(webview) = app.get_webview(&label) {
            let _ = webview.eval("window.getSelection && window.getSelection().removeAllRanges();");
        }
    }

    pub fn print(&self, app: &AppHandle, browser_id: &str) -> bool {
        let label = browser_webview_label(browser_id);
        if let Some(webview) = app.get_webview(&label) {
            return webview.print().is_ok();
        }
        false
    }

    pub fn set_focus_emulation(&self, app: &AppHandle, browser_id: &str, enabled: bool) -> Value {
        let (label, state) = {
            let prefs = self.compat.get_preferences();
            let mut guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            let entry = guard
                .entry(browser_id.to_string())
                .or_insert_with(|| {
                    BrowserViewEntry::new(
                        browser_id,
                        prefs.default_zoom_factor,
                        prefs.sound == "muted",
                    )
                });
            entry.emulate_focus = enabled;
            (entry.label.clone(), entry.to_state_json())
        };
        if let Some(webview) = app.get_webview(&label) {
            apply_cdp_method(
                &webview,
                "Emulation.setFocusEmulationEnabled",
                &json!({ "enabled": enabled }).to_string(),
            );
        }
        self.emit_state(app, browser_id, &state);
        state
    }

    pub fn set_device_mode(&self, app: &AppHandle, browser_id: &str, request: Value) -> Value {
        let enabled = request
            .get("enabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let (label, device_state, state) = {
            let prefs = self.compat.get_preferences();
            let mut guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            let entry = guard
                .entry(browser_id.to_string())
                .or_insert_with(|| {
                    BrowserViewEntry::new(
                        browser_id,
                        prefs.default_zoom_factor,
                        prefs.sound == "muted",
                    )
                });
            let normalized = if enabled {
                Some(build_device_state(&request, entry.bounds))
            } else {
                None
            };
            entry.device = normalized.clone();
            (entry.label.clone(), normalized, entry.to_state_json())
        };
        if let Some(webview) = app.get_webview(&label) {
            if let Some(dev) = device_state {
                let w = dev.get("width").and_then(|v| v.as_u64()).unwrap_or(393);
                let h = dev.get("height").and_then(|v| v.as_u64()).unwrap_or(852);
                let dpr = dev
                    .get("deviceScaleFactor")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(2.0);
                let mobile = dev.get("mobile").and_then(|v| v.as_bool()).unwrap_or(true);
                apply_cdp_method(
                    &webview,
                    "Emulation.setDeviceMetricsOverride",
                    &json!({
                        "width": w,
                        "height": h,
                        "deviceScaleFactor": dpr,
                        "mobile": mobile
                    })
                    .to_string(),
                );
            } else {
                apply_cdp_method(&webview, "Emulation.clearDeviceMetricsOverride", "{}");
            }
        }
        self.emit_state(app, browser_id, &state);
        state
    }

    pub fn toggle_device_mode(&self, app: &AppHandle, browser_id: &str) -> Value {
        let next_enabled = {
            let guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            guard
                .get(browser_id)
                .map(|e| e.device.is_none())
                .unwrap_or(true)
        };
        let payload = if next_enabled {
            json!({
                "enabled": true,
                "profileId": "responsive",
                "orientation": "portrait",
                "width": 393,
                "height": 852,
                "scaleMode": "fit"
            })
        } else {
            json!({ "enabled": false })
        };
        self.set_device_mode(app, browser_id, payload)
    }

    pub fn tab_command(&self, app: &AppHandle, browser_id: &str, action: &str) -> Value {
        let (label, url) = {
            let guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            guard
                .get(browser_id)
                .map(|e| (e.label.clone(), e.url.clone()))
                .unwrap_or_else(|| (browser_webview_label(browser_id), String::new()))
        };

        match action {
            "copy-url" => {
                if !url.is_empty() {
                    let _ = app.clipboard().write_text(url);
                }
            }
            "open-external" => {
                if is_safe_external_url(&url) {
                    let _ = app.opener().open_url(&url, None::<&str>);
                }
            }
            "mute" | "unmute" => {
                let muted = action == "mute";
                let state = {
                    let prefs = self.compat.get_preferences();
                    let mut guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
                    let entry = guard
                        .entry(browser_id.to_string())
                        .or_insert_with(|| {
                            BrowserViewEntry::new(
                                browser_id,
                                prefs.default_zoom_factor,
                                prefs.sound == "muted",
                            )
                        });
                    entry.muted = muted;
                    entry.to_state_json()
                };
                if let Some(webview) = app.get_webview(&label) {
                    apply_webview_muted(&webview, muted);
                }
                self.emit_state(app, browser_id, &state);
                return state;
            }
            _ => {}
        }
        self.get_state(browser_id)
    }

    pub fn clear_data(&self, app: &AppHandle, browser_id: &str) -> Value {
        let label = browser_webview_label(browser_id);
        if let Some(webview) = app.get_webview(&label) {
            let _ = webview.clear_all_browsing_data();
        }
        self.get_state(browser_id)
    }

    pub fn suspend(&self, app: &AppHandle, browser_id: &str) {
        let entry_snap = {
            let mut guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            guard.get_mut(browser_id).map(|entry| {
                entry.visible = false;
                entry.clone()
            })
        };
        if let Some(entry) = entry_snap {
            self.sync_webview_visibility_and_bounds(app, &entry);
        }
    }

    pub fn close(&self, app: &AppHandle, browser_id: &str) {
        let removed = self
            .views
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(browser_id);
        let label = removed
            .map(|e| e.label)
            .unwrap_or_else(|| browser_webview_label(browser_id));
        if let Some(webview) = app.get_webview(&label) {
            let _ = webview.close();
        }
        self.compat.close(browser_id);
    }

    pub fn close_all(&self, app: &AppHandle) {
        let labels: Vec<String> = {
            let mut guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            guard.drain().map(|(_, entry)| entry.label).collect()
        };
        for label in labels {
            if let Some(webview) = app.get_webview(&label) {
                let _ = webview.close();
            }
        }
    }

    pub fn clone_view(
        self: &Arc<Self>,
        app: &AppHandle,
        source_id: &str,
        target_id: &str,
    ) -> Value {
        let source_url = {
            let guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            guard.get(source_id).map(|e| e.url.clone()).unwrap_or_default()
        };
        if !source_url.is_empty() {
            if let Ok(state) = self.navigate(app, target_id, &source_url) {
                return state;
            }
        }
        self.compat.clone_state(source_id, target_id)
    }

    pub fn apply_preferences_to_all(&self, app: &AppHandle) {
        let prefs = self.compat.get_preferences();
        let entries: Vec<(String, String)> = self
            .views
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .map(|(id, e)| (id.clone(), e.label.clone()))
            .collect();
        for (_id, label) in entries {
            if let Some(webview) = app.get_webview(&label) {
                if let Some(ref ua) = prefs.custom_user_agent {
                    apply_webview_user_agent(&webview, ua);
                }
            }
        }
    }

    fn refresh_history_flags(&self, app: &AppHandle, browser_id: &str, webview: &tauri::Webview) {
        let (can_back, can_forward) = query_history_flags(webview);
        let state = {
            let mut guard = self.views.lock().unwrap_or_else(|e| e.into_inner());
            guard.get_mut(browser_id).map(|entry| {
                if let Some(b) = can_back {
                    entry.can_go_back = b;
                }
                if let Some(f) = can_forward {
                    entry.can_go_forward = f;
                }
                entry.to_state_json()
            })
        };
        if let Some(state) = state {
            self.emit_state(app, browser_id, &state);
        }
    }
}

#[cfg(windows)]
fn query_history_flags(webview: &tauri::Webview) -> (Option<bool>, Option<bool>) {
    let result = std::sync::Arc::new(Mutex::new((None, None)));
    let result_clone = Arc::clone(&result);
    let _ = webview.with_webview(move |platform| unsafe {
        if let Ok(core) = platform.controller().CoreWebView2() {
            let mut back = windows_core::BOOL::default();
            let mut fwd = windows_core::BOOL::default();
            let b = core.CanGoBack(&mut back).ok().map(|()| back.as_bool());
            let f = core.CanGoForward(&mut fwd).ok().map(|()| fwd.as_bool());
            *result_clone.lock().unwrap_or_else(|e| e.into_inner()) = (b, f);
        }
    });
    let value = *result.lock().unwrap_or_else(|e| e.into_inner());
    value
}

#[cfg(not(windows))]
fn query_history_flags(_webview: &tauri::Webview) -> (Option<bool>, Option<bool>) {
    (None, None)
}

#[cfg(windows)]
fn native_go_back(webview: &tauri::Webview) -> bool {
    let ok = Arc::new(Mutex::new(false));
    let ok_clone = Arc::clone(&ok);
    let _ = webview.with_webview(move |platform| unsafe {
        if let Ok(core) = platform.controller().CoreWebView2() {
            if core.GoBack().is_ok() {
                *ok_clone.lock().unwrap_or_else(|e| e.into_inner()) = true;
            }
        }
    });
    let value = *ok.lock().unwrap_or_else(|e| e.into_inner());
    value
}

#[cfg(not(windows))]
fn native_go_back(_webview: &tauri::Webview) -> bool {
    false
}

#[cfg(windows)]
fn native_go_forward(webview: &tauri::Webview) -> bool {
    let ok = Arc::new(Mutex::new(false));
    let ok_clone = Arc::clone(&ok);
    let _ = webview.with_webview(move |platform| unsafe {
        if let Ok(core) = platform.controller().CoreWebView2() {
            if core.GoForward().is_ok() {
                *ok_clone.lock().unwrap_or_else(|e| e.into_inner()) = true;
            }
        }
    });
    let value = *ok.lock().unwrap_or_else(|e| e.into_inner());
    value
}

#[cfg(not(windows))]
fn native_go_forward(_webview: &tauri::Webview) -> bool {
    false
}

#[cfg(windows)]
fn native_reload(webview: &tauri::Webview) -> bool {
    let ok = Arc::new(Mutex::new(false));
    let ok_clone = Arc::clone(&ok);
    let _ = webview.with_webview(move |platform| unsafe {
        if let Ok(core) = platform.controller().CoreWebView2() {
            if core.Reload().is_ok() {
                *ok_clone.lock().unwrap_or_else(|e| e.into_inner()) = true;
            }
        }
    });
    let value = *ok.lock().unwrap_or_else(|e| e.into_inner());
    value
}

#[cfg(not(windows))]
fn native_reload(_webview: &tauri::Webview) -> bool {
    false
}

#[cfg(windows)]
fn apply_webview_muted(webview: &tauri::Webview, muted: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_8;
    use windows_core::Interface;
    let _ = webview.with_webview(move |platform| unsafe {
        if let Ok(core) = platform.controller().CoreWebView2() {
            if let Ok(core8) = core.cast::<ICoreWebView2_8>() {
                let _ = core8.SetIsMuted(muted);
            }
        }
    });
}

#[cfg(not(windows))]
fn apply_webview_muted(_webview: &tauri::Webview, _muted: bool) {}

#[cfg(windows)]
fn apply_webview_user_agent(webview: &tauri::Webview, user_agent: &str) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings2;
    use windows_core::{Interface, HSTRING};
    let ua = HSTRING::from(user_agent);
    let _ = webview.with_webview(move |platform| unsafe {
        if let Ok(core) = platform.controller().CoreWebView2() {
            if let Ok(settings) = core.Settings() {
                if let Ok(settings2) = settings.cast::<ICoreWebView2Settings2>() {
                    let _ = settings2.SetUserAgent(&ua);
                }
            }
        }
    });
}

#[cfg(not(windows))]
fn apply_webview_user_agent(_webview: &tauri::Webview, _user_agent: &str) {}

#[cfg(windows)]
fn apply_cdp_method(webview: &tauri::Webview, method: &str, params_json: &str) {
    use windows_core::HSTRING;
    let m = HSTRING::from(method);
    let p = HSTRING::from(params_json);
    let _ = webview.with_webview(move |platform| unsafe {
        if let Ok(core) = platform.controller().CoreWebView2() {
            let _ = core.CallDevToolsProtocolMethod(&m, &p, None);
        }
    });
}

#[cfg(not(windows))]
fn apply_cdp_method(_webview: &tauri::Webview, _method: &str, _params_json: &str) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_urls_localhost_domains_and_search_queries_safely() {
        assert_eq!(
            resolve_navigation_url("https://example.com/docs", "google")
                .unwrap()
                .as_str(),
            "https://example.com/docs"
        );
        assert_eq!(
            resolve_navigation_url("localhost:5178/app", "google")
                .unwrap()
                .as_str(),
            "http://localhost:5178/app"
        );
        assert_eq!(
            resolve_navigation_url("github.com/MoonshotAI/kimi-code", "google")
                .unwrap()
                .as_str(),
            "https://github.com/MoonshotAI/kimi-code"
        );
        assert_eq!(
            resolve_navigation_url("rust webview2 child view", "bing")
                .unwrap()
                .as_str(),
            "https://www.bing.com/search?q=rust+webview2+child+view"
        );
        assert!(resolve_navigation_url("javascript:alert(1)", "google").is_err());
        assert!(resolve_navigation_url("file:///C:/Windows/win.ini", "google").is_err());
        assert!(resolve_navigation_url("   ", "google").is_err());
    }

    #[test]
    fn steps_zoom_factors_predictably_within_bounds() {
        assert!((step_zoom_factor(1.0, "in") - 1.1).abs() < 1e-6);
        assert!((step_zoom_factor(1.0, "out") - 0.9).abs() < 1e-6);
        assert!((step_zoom_factor(1.75, "reset") - 1.0).abs() < 1e-6);
        assert!((step_zoom_factor(5.0, "in") - 5.0).abs() < 1e-6);
        assert!((step_zoom_factor(0.25, "out") - 0.25).abs() < 1e-6);
    }

    #[test]
    fn sanitizes_bounds_and_generates_valid_webview_labels() {
        let b = BrowserBoundsInput {
            x: f64::NAN,
            y: 48.0,
            width: 820.0,
            height: 640.0,
        }
        .sanitized();
        assert_eq!(b.x, 0.0);
        assert!(b.is_non_empty());

        let zero = BrowserBoundsInput {
            x: 0.0,
            y: 0.0,
            width: 0.0,
            height: 100.0,
        }
        .sanitized();
        assert!(!zero.is_non_empty());

        let l1 = browser_webview_label("browser-a:b");
        let l2 = browser_webview_label("browser-a-b");
        assert!(l1.starts_with("kbv-browser-a-b-"));
        assert_ne!(l1, l2);

        let dev = build_device_state(
            &json!({ "enabled": true, "profileId": "responsive", "width": 393, "height": 852 }),
            b,
        );
        assert!(dev.get("displayScale").and_then(|v| v.as_f64()).is_some_and(|v| v.is_finite() && v > 0.0));
        assert!(dev.get("maxDisplayScale").and_then(|v| v.as_f64()).is_some_and(|v| v.is_finite() && v > 0.0));
        assert_eq!(dev.get("deviceScaleFactor").and_then(|v| v.as_f64()), Some(2.0));
        assert_eq!(dev.get("mobile").and_then(|v| v.as_bool()), Some(true));
    }
}
