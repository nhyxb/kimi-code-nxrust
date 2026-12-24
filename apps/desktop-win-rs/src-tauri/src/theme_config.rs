use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PrismVariant {
    #[default]
    Auto,
    Nocturne,
    Moonlight,
    Classic,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum WindowsBackdrop {
    #[default]
    Mica,
    MicaAlt,
    Acrylic,
    Solid,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AmbientIntensity {
    Off,
    #[default]
    Subtle,
    Vivid,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CompanionMode {
    #[default]
    Full,
    WelcomeOnly,
    Off,
}

pub const BUILTIN_THEME_PACK_ID: &str = "prism-sonata";

fn default_active_pack_id() -> String {
    BUILTIN_THEME_PACK_ID.to_string()
}

pub fn sanitize_pack_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.is_empty() || trimmed.len() > 64 {
        return None;
    }
    let bytes = trimmed.as_bytes();
    if !bytes[0].is_ascii_alphanumeric() {
        return None;
    }
    if trimmed.ends_with('.') {
        return None;
    }
    if !bytes
        .iter()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'-' | b'_' | b'.'))
    {
        return None;
    }
    if trimmed.contains("..") {
        return None;
    }
    let stem = trimmed.split('.').next().unwrap_or("");
    if matches!(
        stem,
        "con"
            | "prn"
            | "aux"
            | "nul"
            | "com1"
            | "com2"
            | "com3"
            | "com4"
            | "com5"
            | "com6"
            | "com7"
            | "com8"
            | "com9"
            | "lpt1"
            | "lpt2"
            | "lpt3"
            | "lpt4"
            | "lpt5"
            | "lpt6"
            | "lpt7"
            | "lpt8"
            | "lpt9"
    ) {
        return None;
    }
    Some(trimmed)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrismThemeConfig {
    #[serde(default = "default_active_pack_id")]
    pub active_pack_id: String,
    pub variant: PrismVariant,
    pub backdrop: WindowsBackdrop,
    pub ambient_intensity: AmbientIntensity,
    #[serde(default)]
    pub companion_mode: CompanionMode,
    pub prism_refraction: bool,
    pub piano_rhythm: bool,
    pub sonata_audio: bool,
    pub glass_opacity: f32,
}

impl Default for PrismThemeConfig {
    fn default() -> Self {
        Self {
            active_pack_id: default_active_pack_id(),
            variant: PrismVariant::Auto,
            backdrop: WindowsBackdrop::Mica,
            ambient_intensity: AmbientIntensity::Subtle,
            companion_mode: CompanionMode::Full,
            prism_refraction: true,
            piano_rhythm: true,
            sonata_audio: false,
            glass_opacity: 0.86,
        }
    }
}

impl PrismThemeConfig {
    pub fn sanitized(mut self) -> Self {
        self.active_pack_id =
            sanitize_pack_id(&self.active_pack_id).unwrap_or_else(default_active_pack_id);
        if !self.glass_opacity.is_finite() {
            self.glass_opacity = 0.86;
        }
        self.glass_opacity = self.glass_opacity.clamp(0.55, 1.0);
        self
    }

    pub fn dwm_border_rgb(&self, is_dark: bool) -> (u8, u8, u8) {
        match self.variant {
            PrismVariant::Classic => {
                if is_dark {
                    (46, 46, 46)
                } else {
                    (208, 208, 208)
                }
            }
            PrismVariant::Moonlight => (148, 168, 224),
            PrismVariant::Nocturne => (92, 114, 186),
            PrismVariant::Auto => {
                if is_dark {
                    (92, 114, 186)
                } else {
                    (148, 168, 224)
                }
            }
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrismThemePatch {
    pub active_pack_id: Option<String>,
    pub variant: Option<PrismVariant>,
    pub backdrop: Option<WindowsBackdrop>,
    pub ambient_intensity: Option<AmbientIntensity>,
    pub companion_mode: Option<CompanionMode>,
    pub prism_refraction: Option<bool>,
    pub piano_rhythm: Option<bool>,
    pub sonata_audio: Option<bool>,
    pub glass_opacity: Option<f32>,
}

impl PrismThemeConfig {
    pub fn apply_patch(&self, patch: PrismThemePatch) -> Self {
        Self {
            active_pack_id: patch
                .active_pack_id
                .unwrap_or_else(|| self.active_pack_id.clone()),
            variant: patch.variant.unwrap_or(self.variant),
            backdrop: patch.backdrop.unwrap_or(self.backdrop),
            ambient_intensity: patch.ambient_intensity.unwrap_or(self.ambient_intensity),
            companion_mode: patch.companion_mode.unwrap_or(self.companion_mode),
            prism_refraction: patch.prism_refraction.unwrap_or(self.prism_refraction),
            piano_rhythm: patch.piano_rhythm.unwrap_or(self.piano_rhythm),
            sonata_audio: patch.sonata_audio.unwrap_or(self.sonata_audio),
            glass_opacity: patch.glass_opacity.unwrap_or(self.glass_opacity),
        }
        .sanitized()
    }
}

pub fn load_theme_config(path: &Path) -> PrismThemeConfig {
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str::<PrismThemeConfig>(&raw)
            .map(PrismThemeConfig::sanitized)
            .unwrap_or_default(),
        Err(_) => PrismThemeConfig::default(),
    }
}

pub fn save_theme_config(path: &Path, config: &PrismThemeConfig) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = temp_sibling_path(path);
    let payload = serde_json::to_string_pretty(config)
        .map_err(|err| std::io::Error::new(std::io::ErrorKind::InvalidData, err))?;
    fs::write(&tmp, payload)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

fn temp_sibling_path(path: &Path) -> PathBuf {
    let mut name = path
        .file_name()
        .map(|s| s.to_os_string())
        .unwrap_or_default();
    name.push(".tmp");
    path.with_file_name(name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn sanitizes_out_of_range_and_nan_opacity() {
        let cfg = PrismThemeConfig {
            glass_opacity: f32::NAN,
            ..Default::default()
        }
        .sanitized();
        assert!((cfg.glass_opacity - 0.86).abs() < f32::EPSILON);

        let high = PrismThemeConfig {
            glass_opacity: 4.0,
            ..Default::default()
        }
        .sanitized();
        assert!((high.glass_opacity - 1.0).abs() < f32::EPSILON);

        let low = PrismThemeConfig {
            glass_opacity: 0.1,
            ..Default::default()
        }
        .sanitized();
        assert!((low.glass_opacity - 0.55).abs() < f32::EPSILON);
    }

    #[test]
    fn persists_and_patches_atomically() {
        let dir = tempdir().expect("tempdir");
        let file = dir.path().join("theme.json");
        let base = PrismThemeConfig::default();
        let next = base.apply_patch(PrismThemePatch {
            variant: Some(PrismVariant::Nocturne),
            backdrop: Some(WindowsBackdrop::Acrylic),
            sonata_audio: Some(true),
            glass_opacity: Some(0.75),
            ..Default::default()
        });
        save_theme_config(&file, &next).expect("save");
        let loaded = load_theme_config(&file);
        assert_eq!(loaded, next);
        assert_eq!(loaded.dwm_border_rgb(true), (92, 114, 186));
    }
}
