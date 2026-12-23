use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenInApp {
    pub id: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preferred: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenInResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

struct AppCandidate {
    id: &'static str,
    label: &'static str,
    kind: AppKind,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum AppKind {
    Editor,
    Explorer,
    Terminal,
    Browser,
}

const WINDOWS_APPS: &[AppCandidate] = &[
    AppCandidate {
        id: "vscode",
        label: "VS Code",
        kind: AppKind::Editor,
    },
    AppCandidate {
        id: "vscode-insiders",
        label: "VS Code Insiders",
        kind: AppKind::Editor,
    },
    AppCandidate {
        id: "cursor",
        label: "Cursor",
        kind: AppKind::Editor,
    },
    AppCandidate {
        id: "zed",
        label: "Zed",
        kind: AppKind::Editor,
    },
    AppCandidate {
        id: "typora",
        label: "Typora",
        kind: AppKind::Editor,
    },
    AppCandidate {
        id: "explorer",
        label: "Explorer",
        kind: AppKind::Explorer,
    },
    AppCandidate {
        id: "windows-terminal",
        label: "Windows Terminal",
        kind: AppKind::Terminal,
    },
    AppCandidate {
        id: "git-bash",
        label: "Git Bash",
        kind: AppKind::Terminal,
    },
    AppCandidate {
        id: "chrome",
        label: "Chrome",
        kind: AppKind::Browser,
    },
    AppCandidate {
        id: "edge",
        label: "Edge",
        kind: AppKind::Browser,
    },
    AppCandidate {
        id: "firefox",
        label: "Firefox",
        kind: AppKind::Browser,
    },
    AppCandidate {
        id: "brave",
        label: "Brave",
        kind: AppKind::Browser,
    },
];

fn is_browser_file(path: &str) -> bool {
    matches!(
        Path::new(path)
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some(
            "html"
                | "htm"
                | "svg"
                | "pdf"
                | "png"
                | "jpg"
                | "jpeg"
                | "gif"
                | "webp"
                | "bmp"
                | "ico"
                | "avif"
        )
    )
}

fn is_markdown_file(path: &str) -> bool {
    matches!(
        Path::new(path)
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some("md" | "markdown" | "mdx")
    )
}

fn find_in_path(exe_name: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        let candidate = dir.join(exe_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn candidate_paths(id: &str) -> Vec<PathBuf> {
    let local_app = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
    let program_files = std::env::var_os("ProgramFiles")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Program Files"));
    let program_files_x86 = std::env::var_os("ProgramFiles(x86)")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Program Files (x86)"));

    let mut out = Vec::new();
    match id {
        "vscode" => {
            if let Some(ref la) = local_app {
                out.push(la.join(r"Programs\Microsoft VS Code\Code.exe"));
            }
            out.push(program_files.join(r"Microsoft VS Code\Code.exe"));
            if let Some(p) = find_in_path("code.cmd").or_else(|| find_in_path("Code.exe")) {
                out.push(p);
            }
        }
        "vscode-insiders" => {
            if let Some(ref la) = local_app {
                out.push(la.join(r"Programs\Microsoft VS Code Insiders\Code - Insiders.exe"));
            }
            out.push(program_files.join(r"Microsoft VS Code Insiders\Code - Insiders.exe"));
        }
        "cursor" => {
            if let Some(ref la) = local_app {
                out.push(la.join(r"Programs\cursor\Cursor.exe"));
            }
            if let Some(p) = find_in_path("cursor.cmd").or_else(|| find_in_path("Cursor.exe")) {
                out.push(p);
            }
        }
        "zed" => {
            if let Some(ref la) = local_app {
                out.push(la.join(r"Programs\Zed\Zed.exe"));
            }
            if let Some(p) = find_in_path("zed.exe") {
                out.push(p);
            }
        }
        "typora" => {
            out.push(program_files.join(r"Typora\Typora.exe"));
            if let Some(ref la) = local_app {
                out.push(la.join(r"Programs\Typora\Typora.exe"));
            }
        }
        "explorer" => {
            let root = std::env::var_os("SystemRoot")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
            out.push(root.join("explorer.exe"));
        }
        "windows-terminal" => {
            if let Some(ref la) = local_app {
                out.push(la.join(r"Microsoft\WindowsApps\wt.exe"));
            }
            if let Some(p) = find_in_path("wt.exe") {
                out.push(p);
            }
        }
        "git-bash" => {
            out.push(program_files.join(r"Git\git-bash.exe"));
            out.push(program_files_x86.join(r"Git\git-bash.exe"));
        }
        "chrome" => {
            out.push(program_files.join(r"Google\Chrome\Application\chrome.exe"));
            out.push(program_files_x86.join(r"Google\Chrome\Application\chrome.exe"));
            if let Some(ref la) = local_app {
                out.push(la.join(r"Google\Chrome\Application\chrome.exe"));
            }
        }
        "edge" => {
            out.push(program_files_x86.join(r"Microsoft\Edge\Application\msedge.exe"));
            out.push(program_files.join(r"Microsoft\Edge\Application\msedge.exe"));
        }
        "firefox" => {
            out.push(program_files.join(r"Mozilla Firefox\firefox.exe"));
            out.push(program_files_x86.join(r"Mozilla Firefox\firefox.exe"));
        }
        "brave" => {
            out.push(program_files.join(r"BraveSoftware\Brave-Browser\Application\brave.exe"));
            if let Some(ref la) = local_app {
                out.push(la.join(r"BraveSoftware\Brave-Browser\Application\brave.exe"));
            }
        }
        _ => {}
    }
    out
}

pub fn resolve_app_executable(id: &str) -> Option<PathBuf> {
    candidate_paths(id).into_iter().find(|p| p.is_file())
}

pub fn list_open_in_apps(file_path: Option<&str>) -> Vec<OpenInApp> {
    let want_browsers = file_path.map(is_browser_file).unwrap_or(false);
    let want_typora = file_path.map(is_markdown_file).unwrap_or(false);
    let mut result = Vec::new();
    let mut first_editor_marked = false;

    for app in WINDOWS_APPS {
        if app.id == "typora" && !want_typora {
            continue;
        }
        if app.kind == AppKind::Browser && !want_browsers {
            continue;
        }
        if app.kind == AppKind::Terminal && file_path.is_some() {
            continue;
        }
        if resolve_app_executable(app.id).is_some() || app.id == "explorer" {
            let preferred = if app.kind == AppKind::Editor && !first_editor_marked {
                first_editor_marked = true;
                Some(true)
            } else {
                None
            };
            result.push(OpenInApp {
                id: app.id.to_string(),
                label: app.label.to_string(),
                preferred,
            });
        }
    }
    result
}

pub fn open_path_in_app(app_id: &str, target: &str) -> OpenInResult {
    if target.is_empty() || target.contains('\0') {
        return OpenInResult {
            ok: false,
            error: Some("invalid target path".to_string()),
        };
    }

    let target_path = Path::new(target);
    let dir_target = if target_path.is_file() {
        target_path
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_else(|| target.to_string())
    } else {
        target.to_string()
    };

    let spawn_result = match app_id {
        "explorer" => {
            if target_path.is_file() {
                Command::new("explorer.exe")
                    .arg(format!("/select,{target}"))
                    .spawn()
            } else {
                Command::new("explorer.exe").arg(target).spawn()
            }
        }
        "windows-terminal" => match resolve_app_executable("windows-terminal") {
            Some(exe) => Command::new(exe).args(["-d", &dir_target]).spawn(),
            None => {
                return OpenInResult {
                    ok: false,
                    error: Some("Windows Terminal not found".to_string()),
                }
            }
        },
        "git-bash" => match resolve_app_executable("git-bash") {
            Some(exe) => Command::new(exe).arg(format!("--cd={dir_target}")).spawn(),
            None => {
                return OpenInResult {
                    ok: false,
                    error: Some("Git Bash not found".to_string()),
                }
            }
        },
        other => match resolve_app_executable(other) {
            Some(exe) => {
                if exe
                    .extension()
                    .and_then(|s| s.to_str())
                    .map(|s| s.eq_ignore_ascii_case("cmd"))
                    .unwrap_or(false)
                {
                    Command::new("cmd.exe")
                        .args(["/C", &exe.to_string_lossy(), target])
                        .spawn()
                } else {
                    Command::new(exe).arg(target).spawn()
                }
            }
            None => {
                return OpenInResult {
                    ok: false,
                    error: Some(format!("application '{other}' is not installed")),
                };
            }
        },
    };

    match spawn_result {
        Ok(_) => OpenInResult {
            ok: true,
            error: None,
        },
        Err(err) => OpenInResult {
            ok: false,
            error: Some(err.to_string()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_file_extensions_correctly() {
        assert!(is_markdown_file("README.md"));
        assert!(is_markdown_file("notes.MDX"));
        assert!(!is_markdown_file("main.rs"));
        assert!(is_browser_file("preview.html"));
        assert!(is_browser_file("icon.svg"));
        assert!(!is_browser_file("Cargo.toml"));
    }

    #[test]
    fn always_includes_explorer_in_catalog() {
        let apps = list_open_in_apps(None);
        assert!(apps.iter().any(|a| a.id == "explorer"));
    }
}
