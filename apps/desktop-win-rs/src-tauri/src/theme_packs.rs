use crate::theme_config::{sanitize_pack_id, PrismThemePatch, BUILTIN_THEME_PACK_ID};
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const MAX_PACK_FILES: usize = 128;
const MAX_PACK_TOTAL_BYTES: u64 = 32 * 1024 * 1024;
const MAX_BUNDLE_ASSETS_BYTES: usize = 16 * 1024 * 1024;
const MAX_SINGLE_ASSET_BYTES: usize = 6 * 1024 * 1024;
const MAX_CSS_BYTES: usize = 1024 * 1024;

const BUILTIN_MANIFEST_JSON: &str =
    include_str!("../../theme/packs/prism-sonata/manifest.json");
const BUILTIN_PRISM_CSS: &str = include_str!("../../theme/prism-sonata.css");

const BUILTIN_ASSETS: &[(&str, &[u8])] = &[
    (
        "assets/kimi-girl-avatar.png",
        include_bytes!("../../theme/assets/kimi-girl-avatar.png"),
    ),
    (
        "assets/kimi-girl-welcome.png",
        include_bytes!("../../theme/assets/kimi-girl-welcome.png"),
    ),
    (
        "assets/prism-crest-emblem.png",
        include_bytes!("../../theme/assets/prism-crest-emblem.png"),
    ),
    (
        "assets/prism-k-badge.png",
        include_bytes!("../../theme/assets/prism-k-badge.png"),
    ),
    (
        "assets/kimi-girl-chibi-peek.png",
        include_bytes!("../../theme/assets/kimi-girl-chibi-peek.png"),
    ),
    (
        "assets/kimi-girl-state-thinking.png",
        include_bytes!("../../theme/assets/kimi-girl-state-thinking.png"),
    ),
    (
        "assets/kimi-girl-state-streaming.png",
        include_bytes!("../../theme/assets/kimi-girl-state-streaming.png"),
    ),
    (
        "assets/kimi-girl-state-approval.png",
        include_bytes!("../../theme/assets/kimi-girl-state-approval.png"),
    ),
    (
        "assets/kimi-girl-state-error.png",
        include_bytes!("../../theme/assets/kimi-girl-state-error.png"),
    ),
    (
        "assets/kimi-girl-state-complete.png",
        include_bytes!("../../theme/assets/kimi-girl-state-complete.png"),
    ),
];

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemePackDwmBorder {
    #[serde(default)]
    pub dark: Option<[u8; 3]>,
    #[serde(default)]
    pub light: Option<[u8; 3]>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemePackStyles {
    #[serde(default)]
    pub common: Option<String>,
    #[serde(default)]
    pub nocturne: Option<String>,
    #[serde(default)]
    pub moonlight: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemePackTokens {
    #[serde(default)]
    pub dark: BTreeMap<String, String>,
    #[serde(default)]
    pub light: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemePackAssetRefs {
    #[serde(default)]
    pub avatar: Option<String>,
    #[serde(default)]
    pub welcome: Option<String>,
    #[serde(default)]
    pub emblem: Option<String>,
    #[serde(default)]
    pub badge: Option<String>,
    #[serde(default)]
    pub companion_idle: Option<String>,
    #[serde(default)]
    pub companion_thinking: Option<String>,
    #[serde(default)]
    pub companion_streaming: Option<String>,
    #[serde(default)]
    pub companion_approval: Option<String>,
    #[serde(default)]
    pub companion_error: Option<String>,
    #[serde(default)]
    pub companion_complete: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemePackManifest {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub author: String,
    #[serde(default = "default_pack_version")]
    pub version: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub supports_variants: Vec<String>,
    #[serde(default)]
    pub defaults: Option<PrismThemePatch>,
    #[serde(default)]
    pub dwm_border: Option<ThemePackDwmBorder>,
    #[serde(default)]
    pub styles: ThemePackStyles,
    #[serde(default)]
    pub inline_css: Option<String>,
    #[serde(default)]
    pub tokens: ThemePackTokens,
    #[serde(default)]
    pub assets: ThemePackAssetRefs,
}

fn default_schema_version() -> u32 {
    1
}

fn default_pack_version() -> String {
    "1.0.0".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemePackSummary {
    pub id: String,
    pub name: String,
    pub author: String,
    pub version: String,
    pub description: String,
    pub source: String, // "builtin" | "user" | "override"
    pub dir_path: Option<String>,
    pub updated_at_ms: u64,
    pub dwm_border: Option<ThemePackDwmBorder>,
    pub asset_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemePackBundle {
    pub summary: ThemePackSummary,
    pub is_builtin_default: bool,
    pub css_text: String,
    pub tokens: ThemePackTokens,
    pub assets: BTreeMap<String, String>,
    pub defaults: Option<PrismThemePatch>,
    pub revision: String,
}

pub struct ThemePackManager {
    themes_dir: PathBuf,
}

fn builtin_manifest() -> ThemePackManifest {
    serde_json::from_str::<ThemePackManifest>(BUILTIN_MANIFEST_JSON)
        .expect("builtin prism-sonata manifest must be valid JSON")
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn validate_rel_path(rel: &str) -> Result<PathBuf, String> {
    let trimmed = rel.trim().replace('\\', "/");
    if trimmed.is_empty() || trimmed.starts_with('/') || trimmed.contains(':') {
        return Err(format!("invalid relative path in theme pack: {rel}"));
    }
    let mut out = PathBuf::new();
    for comp in Path::new(&trimmed).components() {
        match comp {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            _ => return Err(format!("unsafe path traversal in theme pack: {rel}")),
        }
    }
    if out.as_os_str().is_empty() {
        return Err(format!("empty relative path in theme pack: {rel}"));
    }
    Ok(out)
}

fn sanitize_css_tokens(tokens: &ThemePackTokens) -> ThemePackTokens {
    let filter_map = |src: &BTreeMap<String, String>| -> BTreeMap<String, String> {
        src.iter()
            .filter(|(k, v)| {
                k.starts_with("--")
                    && k.len() <= 96
                    && k[2..]
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
                    && !v.contains([';', '{', '}', '\n', '\r'])
                    && v.len() <= 512
            })
            .map(|(k, v)| (k.clone(), v.trim().to_string()))
            .collect()
    };
    ThemePackTokens {
        dark: filter_map(&tokens.dark),
        light: filter_map(&tokens.light),
    }
}

fn mime_for_asset(path: &Path) -> Option<&'static str> {
    match path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => Some("image/png"),
        Some("jpg") | Some("jpeg") => Some("image/jpeg"),
        Some("webp") => Some("image/webp"),
        Some("gif") => Some("image/gif"),
        Some("svg") => Some("image/svg+xml"),
        _ => None,
    }
}

pub fn sanitize_theme_css(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut remaining = raw;
    while !remaining.is_empty() {
        let lower = remaining.to_ascii_lowercase();
        if lower.starts_with("@import") {
            if let Some(semi) = remaining.find(';') {
                remaining = &remaining[semi + 1..];
                continue;
            }
            break;
        }
        if lower.starts_with("url(") {
            if let Some(end) = remaining.find(')') {
                let inner = remaining[4..end].trim().trim_matches(|c| c == '"' || c == '\'');
                let inner_lower = inner.to_ascii_lowercase();
                let is_remote = inner_lower.starts_with("http://")
                    || inner_lower.starts_with("https://")
                    || inner_lower.starts_with("//")
                    || inner_lower.starts_with("javascript:")
                    || inner_lower.starts_with("file:");
                if is_remote {
                    out.push_str("none");
                } else {
                    out.push_str(&remaining[..=end]);
                }
                remaining = &remaining[end + 1..];
                continue;
            }
        }
        let Some(ch) = remaining.chars().next() else {
            break;
        };
        out.push(ch);
        remaining = &remaining[ch.len_utf8()..];
    }
    out
}

fn read_asset_data_url(
    pack_dir: &Path,
    rel: &str,
    remaining_budget: &mut usize,
) -> Option<String> {
    let rel_path = validate_rel_path(rel).ok()?;
    let full_path = pack_dir.join(&rel_path);
    let mime = mime_for_asset(&full_path)?;
    let meta = fs::metadata(&full_path).ok()?;
    let size = meta.len() as usize;
    if !meta.is_file() || size > MAX_SINGLE_ASSET_BYTES || size > *remaining_budget {
        return None;
    }
    let bytes = fs::read(&full_path).ok()?;
    if bytes.len() > *remaining_budget {
        return None;
    }
    *remaining_budget = remaining_budget.saturating_sub(bytes.len());
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Some(format!("data:{mime};base64,{encoded}"))
}

fn read_optional_css(pack_dir: &Path, rel: Option<&str>) -> String {
    let Some(rel) = rel.map(str::trim).filter(|s| !s.is_empty()) else {
        return String::new();
    };
    let Ok(rel_path) = validate_rel_path(rel) else {
        return String::new();
    };
    let full = pack_dir.join(rel_path);
    let Ok(meta) = fs::metadata(&full) else {
        return String::new();
    };
    if !meta.is_file() || meta.len() as usize > MAX_CSS_BYTES {
        return String::new();
    }
    sanitize_theme_css(&fs::read_to_string(full).unwrap_or_default())
}

fn dir_fingerprint(dir: &Path) -> (String, u64) {
    let mut entries = Vec::new();
    let mut latest_ms: u64 = 0;
    fn walk(base: &Path, current: &Path, out: &mut Vec<String>, latest: &mut u64) {
        let Ok(rd) = fs::read_dir(current) else {
            return;
        };
        for entry in rd.flatten() {
            let path = entry.path();
            if let Ok(meta) = entry.metadata() {
                if meta.is_dir() {
                    walk(base, &path, out, latest);
                } else if meta.is_file() {
                    let rel = path
                        .strip_prefix(base)
                        .unwrap_or(&path)
                        .to_string_lossy()
                        .replace('\\', "/");
                    let mtime_ns = meta
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_nanos())
                        .unwrap_or(0);
                    let mtime_ms = (mtime_ns / 1_000_000) as u64;
                    if mtime_ms > *latest {
                        *latest = mtime_ms;
                    }
                    out.push(format!("{rel}:{}:{mtime_ns}", meta.len()));
                }
            }
        }
    }
    walk(dir, dir, &mut entries, &mut latest_ms);
    entries.sort();
    // FNV-1a 64-bit hash for fast deterministic change fingerprint
    let mut hash: u64 = 0xcbf29ce484222325;
    for item in entries {
        for b in item.as_bytes() {
            hash ^= u64::from(*b);
            hash = hash.wrapping_mul(0x100000001b3);
        }
        hash ^= b'\n' as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    (format!("{hash:016x}"), latest_ms)
}

fn asset_slots(refs: &ThemePackAssetRefs) -> Vec<(&'static str, Option<&str>)> {
    vec![
        ("avatar", refs.avatar.as_deref()),
        ("welcome", refs.welcome.as_deref()),
        ("emblem", refs.emblem.as_deref()),
        ("badge", refs.badge.as_deref()),
        ("companionIdle", refs.companion_idle.as_deref()),
        ("companionThinking", refs.companion_thinking.as_deref()),
        ("companionStreaming", refs.companion_streaming.as_deref()),
        ("companionApproval", refs.companion_approval.as_deref()),
        ("companionError", refs.companion_error.as_deref()),
        ("companionComplete", refs.companion_complete.as_deref()),
    ]
}

fn count_asset_refs(refs: &ThemePackAssetRefs) -> usize {
    asset_slots(refs)
        .into_iter()
        .filter(|(_, p)| p.is_some_and(|s| !s.trim().is_empty()))
        .count()
}

fn validate_manifest(mut manifest: ThemePackManifest) -> Result<ThemePackManifest, String> {
    if manifest.schema_version != 1 {
        return Err(format!(
            "unsupported theme pack schemaVersion: {}",
            manifest.schema_version
        ));
    }
    manifest.id = sanitize_pack_id(&manifest.id)
        .ok_or_else(|| format!("invalid theme pack id: {}", manifest.id))?;
    manifest.name = manifest.name.trim().to_string();
    if manifest.name.is_empty() || manifest.name.len() > 80 {
        return Err("theme pack name must be 1..80 characters".to_string());
    }
    if manifest.version.trim().is_empty() {
        manifest.version = default_pack_version();
    }
    manifest.tokens = sanitize_css_tokens(&manifest.tokens);
    Ok(manifest)
}

impl ThemePackManager {
    pub fn new(themes_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&themes_dir);
        Self { themes_dir }
    }

    pub fn themes_dir(&self) -> &Path {
        &self.themes_dir
    }

    pub fn dir_snapshot_token(&self) -> String {
        dir_fingerprint(&self.themes_dir).0
    }

    fn builtin_summary(&self) -> ThemePackSummary {
        let m = builtin_manifest();
        ThemePackSummary {
            id: m.id,
            name: m.name,
            author: m.author,
            version: m.version,
            description: m.description,
            source: "builtin".to_string(),
            dir_path: None,
            updated_at_ms: 0,
            dwm_border: m.dwm_border,
            asset_count: count_asset_refs(&m.assets),
        }
    }

    fn read_disk_manifest(&self, pack_dir: &Path) -> Result<ThemePackManifest, String> {
        let raw = fs::read_to_string(pack_dir.join("manifest.json"))
            .map_err(|e| format!("failed to read manifest.json: {e}"))?;
        let parsed = serde_json::from_str::<ThemePackManifest>(&raw)
            .map_err(|e| format!("invalid manifest.json: {e}"))?;
        validate_manifest(parsed)
    }

    pub fn list_packs(&self) -> Vec<ThemePackSummary> {
        let mut by_id: BTreeMap<String, ThemePackSummary> = BTreeMap::new();
        let builtin = self.builtin_summary();
        by_id.insert(builtin.id.clone(), builtin);

        if let Ok(entries) = fs::read_dir(&self.themes_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }
                let Ok(manifest) = self.read_disk_manifest(&path) else {
                    continue;
                };
                let (_, updated_at_ms) = dir_fingerprint(&path);
                let is_override = manifest.id == BUILTIN_THEME_PACK_ID;
                by_id.insert(
                    manifest.id.clone(),
                    ThemePackSummary {
                        id: manifest.id,
                        name: manifest.name,
                        author: manifest.author,
                        version: manifest.version,
                        description: manifest.description,
                        source: if is_override {
                            "override".to_string()
                        } else {
                            "user".to_string()
                        },
                        dir_path: Some(path.to_string_lossy().into_owned()),
                        updated_at_ms,
                        dwm_border: manifest.dwm_border,
                        asset_count: count_asset_refs(&manifest.assets),
                    },
                );
            }
        }

        let mut list: Vec<ThemePackSummary> = by_id.into_values().collect();
        list.sort_by(|a, b| {
            let a_pri = i32::from(a.id != BUILTIN_THEME_PACK_ID);
            let b_pri = i32::from(b.id != BUILTIN_THEME_PACK_ID);
            a_pri.cmp(&b_pri).then_with(|| a.name.cmp(&b.name))
        });
        list
    }

    pub fn dwm_border_for_pack(&self, pack_id: &str, is_dark: bool) -> Option<(u8, u8, u8)> {
        let sanitized = sanitize_pack_id(pack_id)?;
        let candidate_dir = self.themes_dir.join(&sanitized);
        let border = if candidate_dir.join("manifest.json").is_file() {
            self.read_disk_manifest(&candidate_dir)
                .ok()
                .and_then(|m| m.dwm_border)
        } else if sanitized == BUILTIN_THEME_PACK_ID {
            builtin_manifest().dwm_border
        } else {
            None
        }?;
        let rgb = if is_dark { border.dark } else { border.light }?;
        Some((rgb[0], rgb[1], rgb[2]))
    }

    pub fn load_bundle(&self, pack_id: &str) -> ThemePackBundle {
        let sanitized = sanitize_pack_id(pack_id)
            .unwrap_or_else(|| BUILTIN_THEME_PACK_ID.to_string());
        let candidate_dir = self.themes_dir.join(&sanitized);
        if candidate_dir.join("manifest.json").is_file() {
            if let Ok(manifest) = self.read_disk_manifest(&candidate_dir) {
                let (revision, updated_at_ms) = dir_fingerprint(&candidate_dir);
                let mut css_parts = Vec::new();
                let common = read_optional_css(&candidate_dir, manifest.styles.common.as_deref());
                if !common.is_empty() {
                    css_parts.push(common);
                }
                let nocturne =
                    read_optional_css(&candidate_dir, manifest.styles.nocturne.as_deref());
                if !nocturne.is_empty() {
                    css_parts.push(nocturne);
                }
                let moonlight =
                    read_optional_css(&candidate_dir, manifest.styles.moonlight.as_deref());
                if !moonlight.is_empty() {
                    css_parts.push(moonlight);
                }
                if let Some(ref inline) = manifest.inline_css {
                    if !inline.trim().is_empty() && inline.len() <= MAX_CSS_BYTES {
                        css_parts.push(sanitize_theme_css(inline));
                    }
                }
                let mut assets = BTreeMap::new();
                let mut remaining_asset_budget = MAX_BUNDLE_ASSETS_BYTES;
                for (slot, rel_opt) in asset_slots(&manifest.assets) {
                    if let Some(rel) = rel_opt {
                        if let Some(url) =
                            read_asset_data_url(&candidate_dir, rel, &mut remaining_asset_budget)
                        {
                            assets.insert(slot.to_string(), url);
                        }
                    }
                }
                let is_override = manifest.id == BUILTIN_THEME_PACK_ID;
                let summary = ThemePackSummary {
                    id: manifest.id.clone(),
                    name: manifest.name.clone(),
                    author: manifest.author.clone(),
                    version: manifest.version.clone(),
                    description: manifest.description.clone(),
                    source: if is_override {
                        "override".to_string()
                    } else {
                        "user".to_string()
                    },
                    dir_path: Some(candidate_dir.to_string_lossy().into_owned()),
                    updated_at_ms,
                    dwm_border: manifest.dwm_border.clone(),
                    asset_count: assets.len(),
                };
                return ThemePackBundle {
                    summary,
                    is_builtin_default: false,
                    css_text: css_parts.join("\n\n"),
                    tokens: sanitize_css_tokens(&manifest.tokens),
                    assets,
                    defaults: manifest.defaults,
                    revision,
                };
            }
        }

        let builtin = builtin_manifest();
        ThemePackBundle {
            summary: self.builtin_summary(),
            is_builtin_default: true,
            css_text: String::new(),
            tokens: sanitize_css_tokens(&builtin.tokens),
            assets: BTreeMap::new(),
            defaults: builtin.defaults,
            revision: format!("builtin-{}", builtin.version),
        }
    }

    pub fn import_from_path(&self, source_path: &Path) -> Result<ThemePackSummary, String> {
        if !source_path.exists() {
            return Err("selected theme pack file does not exist".to_string());
        }

        if source_path.is_dir() {
            return self.import_from_directory(source_path);
        }

        let ext = source_path
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();

        if ext == "json" {
            let file_name = source_path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or_default();
            if file_name.eq_ignore_ascii_case("manifest.json") {
                if let Some(parent) = source_path.parent() {
                    return self.import_from_directory(parent);
                }
            }
            return self.import_from_single_json(source_path);
        }

        self.import_from_zip(source_path)
    }

    fn import_from_single_json(&self, json_path: &Path) -> Result<ThemePackSummary, String> {
        let raw = fs::read_to_string(json_path)
            .map_err(|e| format!("failed to read theme json: {e}"))?;
        let manifest = validate_manifest(
            serde_json::from_str::<ThemePackManifest>(&raw)
                .map_err(|e| format!("invalid theme json: {e}"))?,
        )?;
        let target_dir = self.themes_dir.join(&manifest.id);
        let stage_dir = self
            .themes_dir
            .join(format!(".import-{}-{}", manifest.id, now_unix_ms()));
        fs::create_dir_all(&stage_dir).map_err(|e| format!("failed to create staging dir: {e}"))?;
        let pretty = serde_json::to_string_pretty(&manifest)
            .map_err(|e| format!("failed to serialize manifest: {e}"))?;
        fs::write(stage_dir.join("manifest.json"), pretty)
            .map_err(|e| format!("failed to write manifest.json: {e}"))?;
        replace_dir_atomically(&stage_dir, &target_dir)?;
        self.list_packs()
            .into_iter()
            .find(|p| p.id == manifest.id)
            .ok_or_else(|| "imported theme pack could not be reloaded".to_string())
    }

    fn import_from_directory(&self, dir: &Path) -> Result<ThemePackSummary, String> {
        let manifest = self.read_disk_manifest(dir)?;
        let target_dir = self.themes_dir.join(&manifest.id);
        let canon_src = fs::canonicalize(dir).map_err(|e| format!("invalid source dir: {e}"))?;
        let canon_themes = fs::canonicalize(&self.themes_dir).unwrap_or_else(|_| self.themes_dir.clone());
        if canon_themes.starts_with(&canon_src) {
            return Err("source directory cannot contain the themes storage directory".to_string());
        }
        if fs::canonicalize(&target_dir).ok().as_ref() == Some(&canon_src) {
            return self
                .list_packs()
                .into_iter()
                .find(|p| p.id == manifest.id)
                .ok_or_else(|| "theme pack not found".to_string());
        }
        let stage_dir = self
            .themes_dir
            .join(format!(".import-{}-{}", manifest.id, now_unix_ms()));
        let mut count = 0usize;
        let mut total_bytes = 0u64;
        copy_dir_bounded(&canon_src, &stage_dir, &canon_themes, &mut count, &mut total_bytes)?;
        replace_dir_atomically(&stage_dir, &target_dir)?;
        self.list_packs()
            .into_iter()
            .find(|p| p.id == manifest.id)
            .ok_or_else(|| "imported theme pack could not be reloaded".to_string())
    }

    fn import_from_zip(&self, zip_path: &Path) -> Result<ThemePackSummary, String> {
        let file = fs::File::open(zip_path)
            .map_err(|e| format!("failed to open theme archive: {e}"))?;
        let mut archive =
            ZipArchive::new(file).map_err(|e| format!("invalid zip theme archive: {e}"))?;

        if archive.len() > MAX_PACK_FILES {
            return Err(format!(
                "theme archive contains too many files ({} > {MAX_PACK_FILES})",
                archive.len()
            ));
        }

        // Collect validated entries with strict streaming byte cap (prevents zip-bomb OOM)
        let mut raw_entries: Vec<(PathBuf, Vec<u8>)> = Vec::new();
        let mut total_bytes: u64 = 0;

        for idx in 0..archive.len() {
            let entry = archive
                .by_index(idx)
                .map_err(|e| format!("failed to read zip entry: {e}"))?;
            if entry.is_dir() {
                continue;
            }
            let rel = validate_rel_path(entry.name())?;
            let remaining = MAX_PACK_TOTAL_BYTES.saturating_sub(total_bytes);
            let per_entry_limit = remaining.min(MAX_SINGLE_ASSET_BYTES as u64);
            let mut buf = Vec::new();
            entry
                .take(per_entry_limit.saturating_add(1))
                .read_to_end(&mut buf)
                .map_err(|e| format!("failed to decompress zip entry: {e}"))?;
            if buf.len() as u64 > per_entry_limit {
                return Err("theme entry exceeds size limit".to_string());
            }
            total_bytes = total_bytes.saturating_add(buf.len() as u64);
            if total_bytes > MAX_PACK_TOTAL_BYTES {
                return Err("theme archive exceeds maximum unpacked size (32 MB)".to_string());
            }
            raw_entries.push((rel, buf));
        }

        let prefix = detect_manifest_prefix(&raw_entries)
            .ok_or_else(|| "theme archive is missing manifest.json".to_string())?;

        let mut normalized: Vec<(PathBuf, Vec<u8>)> = Vec::new();
        let mut manifest_bytes: Option<&[u8]> = None;
        for (rel, data) in &raw_entries {
            let stripped = match &prefix {
                Some(p) => match rel.strip_prefix(p) {
                    Ok(rest) => rest.to_path_buf(),
                    Err(_) => continue,
                },
                None => rel.clone(),
            };
            if stripped.as_os_str().is_empty() {
                continue;
            }
            if stripped == Path::new("manifest.json") {
                manifest_bytes = Some(data.as_slice());
            }
            normalized.push((stripped, data.clone()));
        }

        let manifest_raw = manifest_bytes
            .ok_or_else(|| "theme archive is missing manifest.json".to_string())?;
        let manifest_str = std::str::from_utf8(manifest_raw)
            .map_err(|_| "manifest.json is not valid UTF-8".to_string())?;
        let manifest = validate_manifest(
            serde_json::from_str::<ThemePackManifest>(manifest_str)
                .map_err(|e| format!("invalid manifest.json: {e}"))?,
        )?;

        let stage_dir = self
            .themes_dir
            .join(format!(".import-{}-{}", manifest.id, now_unix_ms()));
        fs::create_dir_all(&stage_dir).map_err(|e| format!("failed to create staging dir: {e}"))?;
        for (rel, data) in normalized {
            let dest = stage_dir.join(rel);
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("failed to create dir in theme pack: {e}"))?;
            }
            fs::write(&dest, data).map_err(|e| format!("failed to write theme file: {e}"))?;
        }

        let target_dir = self.themes_dir.join(&manifest.id);
        replace_dir_atomically(&stage_dir, &target_dir)?;

        self.list_packs()
            .into_iter()
            .find(|p| p.id == manifest.id)
            .ok_or_else(|| "imported theme pack could not be loaded".to_string())
    }

    pub fn export_to_zip(&self, pack_id: &str, dest_path: &Path) -> Result<String, String> {
        let sanitized = sanitize_pack_id(pack_id)
            .ok_or_else(|| format!("invalid theme pack id: {pack_id}"))?;
        if let Some(parent) = dest_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("failed to create export directory: {e}"))?;
        }
        let file = fs::File::create(dest_path)
            .map_err(|e| format!("failed to create export file: {e}"))?;
        let mut zip = ZipWriter::new(file);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        let disk_dir = self.themes_dir.join(&sanitized);
        if disk_dir.join("manifest.json").is_file() {
            write_dir_to_zip(&mut zip, &disk_dir, &disk_dir, options)?;
        } else if sanitized == BUILTIN_THEME_PACK_ID {
            zip.start_file("manifest.json", options)
                .map_err(|e| e.to_string())?;
            zip.write_all(BUILTIN_MANIFEST_JSON.as_bytes())
                .map_err(|e| e.to_string())?;

            zip.start_file("styles/prism-sonata.css", options)
                .map_err(|e| e.to_string())?;
            zip.write_all(BUILTIN_PRISM_CSS.as_bytes())
                .map_err(|e| e.to_string())?;

            for (rel, bytes) in BUILTIN_ASSETS {
                zip.start_file(*rel, options).map_err(|e| e.to_string())?;
                zip.write_all(bytes).map_err(|e| e.to_string())?;
            }
        } else {
            return Err(format!("theme pack not found: {sanitized}"));
        }

        zip.finish().map_err(|e| format!("failed to finalize zip: {e}"))?;
        Ok(dest_path.to_string_lossy().into_owned())
    }

    pub fn delete_pack(&self, pack_id: &str) -> Result<bool, String> {
        let sanitized = sanitize_pack_id(pack_id)
            .ok_or_else(|| format!("invalid theme pack id: {pack_id}"))?;
        let target_dir = self.themes_dir.join(&sanitized);
        if !target_dir.exists() {
            return Ok(false);
        }
        fs::remove_dir_all(&target_dir)
            .map_err(|e| format!("failed to remove theme pack: {e}"))?;
        Ok(true)
    }
}

fn detect_manifest_prefix(entries: &[(PathBuf, Vec<u8>)]) -> Option<Option<PathBuf>> {
    if entries.iter().any(|(p, _)| p == Path::new("manifest.json")) {
        return Some(None);
    }
    let mut candidates: Vec<PathBuf> = entries
        .iter()
        .filter_map(|(p, _)| {
            let comps: Vec<_> = p.components().collect();
            if comps.len() == 2 && comps[1].as_os_str() == "manifest.json" {
                Some(PathBuf::from(comps[0].as_os_str()))
            } else {
                None
            }
        })
        .collect();
    candidates.sort();
    candidates.dedup();
    if candidates.len() == 1 {
        Some(Some(candidates.remove(0)))
    } else {
        None
    }
}

fn copy_dir_bounded(
    src: &Path,
    dst: &Path,
    forbidden_root: &Path,
    count: &mut usize,
    total_bytes: &mut u64,
) -> Result<(), String> {
    *count += 1;
    if *count > MAX_PACK_FILES {
        return Err("theme pack exceeds maximum file count".to_string());
    }
    fs::create_dir_all(dst).map_err(|e| format!("failed to create directory: {e}"))?;
    let rd = fs::read_dir(src).map_err(|e| format!("failed to read directory: {e}"))?;
    for entry in rd.flatten() {
        let path = entry.path();
        if fs::canonicalize(&path).ok().as_ref() == Some(&forbidden_root.to_path_buf()) {
            continue;
        }
        let name = entry.file_name();
        let target = dst.join(name);
        let meta = entry
            .metadata()
            .map_err(|e| format!("failed to inspect file: {e}"))?;
        if meta.is_dir() {
            copy_dir_bounded(&path, &target, forbidden_root, count, total_bytes)?;
        } else if meta.is_file() {
            *count += 1;
            if *count > MAX_PACK_FILES {
                return Err("theme pack exceeds maximum file count".to_string());
            }
            *total_bytes = total_bytes.saturating_add(meta.len());
            if *total_bytes > MAX_PACK_TOTAL_BYTES {
                return Err("theme pack exceeds maximum size (32 MB)".to_string());
            }
            fs::copy(&path, &target).map_err(|e| format!("failed to copy theme file: {e}"))?;
        }
    }
    Ok(())
}

fn replace_dir_atomically(stage_dir: &Path, target_dir: &Path) -> Result<(), String> {
    if target_dir.exists() {
        let backup = target_dir.with_file_name(format!(
            ".backup-{}-{}",
            target_dir
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("pack"),
            now_unix_ms()
        ));
        fs::rename(target_dir, &backup).map_err(|e| format!("failed to replace existing pack: {e}"))?;
        if let Err(err) = fs::rename(stage_dir, target_dir) {
            let _ = fs::rename(&backup, target_dir);
            let _ = fs::remove_dir_all(stage_dir);
            return Err(format!("failed to install theme pack: {err}"));
        }
        let _ = fs::remove_dir_all(&backup);
    } else {
        fs::rename(stage_dir, target_dir).map_err(|e| {
            let _ = fs::remove_dir_all(stage_dir);
            format!("failed to install theme pack: {e}")
        })?;
    }
    Ok(())
}

fn write_dir_to_zip(
    zip: &mut ZipWriter<fs::File>,
    root: &Path,
    current: &Path,
    options: SimpleFileOptions,
) -> Result<(), String> {
    let rd = fs::read_dir(current).map_err(|e| format!("failed to read pack dir: {e}"))?;
    let mut paths: Vec<PathBuf> = rd.flatten().map(|e| e.path()).collect();
    paths.sort();
    for path in paths {
        if path.is_dir() {
            write_dir_to_zip(zip, root, &path, options)?;
        } else if path.is_file() {
            let rel = path
                .strip_prefix(root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            zip.start_file(&rel, options).map_err(|e| e.to_string())?;
            let bytes = fs::read(&path).map_err(|e| format!("failed to read {rel}: {e}"))?;
            zip.write_all(&bytes).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn lists_builtin_pack_and_exports_reimports_zip_roundtrip() {
        let dir = tempdir().expect("tempdir");
        let manager = ThemePackManager::new(dir.path().join("themes"));
        let packs = manager.list_packs();
        assert_eq!(packs.len(), 1);
        assert_eq!(packs[0].id, BUILTIN_THEME_PACK_ID);
        assert_eq!(packs[0].source, "builtin");
        assert_eq!(packs[0].asset_count, 10);

        // Export builtin Prism Sonata pack as .kimi-theme.zip
        let zip_path = dir.path().join("prism-sonata.kimi-theme.zip");
        manager
            .export_to_zip(BUILTIN_THEME_PACK_ID, &zip_path)
            .expect("export builtin zip");
        assert!(zip_path.is_file());

        // Import it into a second manager -> becomes user override with full CSS & 10 assets
        let dir2 = tempdir().expect("tempdir2");
        let manager2 = ThemePackManager::new(dir2.path().join("themes"));
        let imported = manager2
            .import_from_path(&zip_path)
            .expect("import exported zip");
        assert_eq!(imported.id, BUILTIN_THEME_PACK_ID);
        assert_eq!(imported.source, "override");

        let bundle = manager2.load_bundle(BUILTIN_THEME_PACK_ID);
        assert!(!bundle.is_builtin_default);
        assert!(bundle.css_text.contains("prism"));
        assert_eq!(bundle.assets.len(), 10);
        assert!(bundle
            .assets
            .get("companionThinking")
            .is_some_and(|u| u.starts_with("data:image/png;base64,")));
    }

    #[test]
    fn imports_single_json_theme_pack_and_detects_hot_reload_changes() {
        let dir = tempdir().expect("tempdir");
        let manager = ThemePackManager::new(dir.path().join("themes"));
        let json_file = dir.path().join("midnight-sakura.json");
        fs::write(
            &json_file,
            r##"{
              "schemaVersion": 1,
              "id": "midnight-sakura",
              "name": "Midnight Sakura",
              "author": "Tester",
              "version": "1.0.0",
              "description": "Custom sakura accent pack",
              "inlineCss": ":root { --custom-sakura: #ff8fb1; }",
              "tokens": {
                "dark": { "--color-accent": "#ff8fb1", "bad-key": "ignored" },
                "light": { "--color-accent": "#d94f7a" }
              },
              "dwmBorder": { "dark": [255, 143, 177], "light": [217, 79, 122] }
            }"##,
        )
        .expect("write json");

        let imported = manager.import_from_path(&json_file).expect("import json");
        assert_eq!(imported.id, "midnight-sakura");
        assert_eq!(imported.source, "user");

        let tok1 = manager.dir_snapshot_token();
        let bundle1 = manager.load_bundle("midnight-sakura");
        assert_eq!(
            bundle1.tokens.dark.get("--color-accent").map(String::as_str),
            Some("#ff8fb1")
        );
        assert!(!bundle1.tokens.dark.contains_key("bad-key"));
        assert_eq!(
            manager.dwm_border_for_pack("midnight-sakura", true),
            Some((255, 143, 177))
        );

        // Simulate user live-editing manifest on disk
        let disk_manifest = manager
            .themes_dir()
            .join("midnight-sakura")
            .join("manifest.json");
        let updated = fs::read_to_string(&disk_manifest)
            .expect("read")
            .replace("#ff8fb1", "#ffa6c9");
        fs::write(&disk_manifest, updated).expect("update");
        let tok2 = manager.dir_snapshot_token();
        assert_ne!(tok1, tok2);

        let bundle2 = manager.load_bundle("midnight-sakura");
        assert_ne!(bundle1.revision, bundle2.revision);
        assert_eq!(
            bundle2.tokens.dark.get("--color-accent").map(String::as_str),
            Some("#ffa6c9")
        );

        assert!(manager.delete_pack("midnight-sakura").expect("delete"));
        assert_eq!(manager.list_packs().len(), 1);
    }

    #[test]
    fn rejects_zip_slip_path_traversal_on_import() {
        let dir = tempdir().expect("tempdir");
        let manager = ThemePackManager::new(dir.path().join("themes"));
        let evil_zip = dir.path().join("evil.zip");
        {
            let f = fs::File::create(&evil_zip).expect("create");
            let mut zw = ZipWriter::new(f);
            let opts = SimpleFileOptions::default();
            zw.start_file("../escape.txt", opts).expect("start");
            zw.write_all(b"pwned").expect("write");
            zw.finish().expect("finish");
        }
        let err = manager
            .import_from_path(&evil_zip)
            .expect_err("must reject traversal");
        assert!(err.contains("unsafe path traversal"));
    }

    #[test]
    fn sanitizes_remote_css_imports_urls_and_reserved_pack_ids() {
        let dirty = "@import url('https://evil.example/a.css'); body { background: url(https://evil.example/bg.png); color: #fff; mask: url(data:image/png;base64,AAAA); }";
        let clean = sanitize_theme_css(dirty);
        assert!(!clean.contains("@import"));
        assert!(!clean.contains("https://evil.example"));
        assert!(clean.contains("background: none;"));
        assert!(clean.contains("data:image/png;base64,AAAA"));

        assert!(sanitize_pack_id("con").is_none());
        assert!(sanitize_pack_id("NUL.theme").is_none());
        assert!(sanitize_pack_id("trailing.").is_none());
        assert_eq!(sanitize_pack_id("My-Theme_1"), Some("my-theme_1".to_string()));
    }

    #[test]
    fn rejects_parent_directory_containing_themes_storage() {
        let dir = tempdir().expect("tempdir");
        let themes_dir = dir.path().join("themes");
        let manager = ThemePackManager::new(themes_dir);
        fs::write(
            dir.path().join("manifest.json"),
            r#"{"schemaVersion":1,"id":"loop-pack","name":"Loop Pack"}"#,
        )
        .expect("write manifest");
        let err = manager
            .import_from_path(dir.path())
            .expect_err("must refuse ancestor containing themes dir");
        assert!(err.contains("cannot contain the themes storage directory"));
    }
}
