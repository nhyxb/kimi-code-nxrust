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

const REMOTE_OPEN_SCHEMES: &[(&str, &str)] = &[
    ("vscode", "vscode"),
    ("vscode-insiders", "vscode-insiders"),
    ("cursor", "cursor"),
    ("zed", "zed"),
];

#[derive(Debug, PartialEq, Eq)]
struct SshDestination {
    user: Option<String>,
    host_name: String,
    port: Option<u16>,
}

#[derive(Serialize)]
struct HexAuthority<'a> {
    #[serde(rename = "hostName")]
    host_name: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    user: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    port: Option<u16>,
}

fn encode_uri_component(input: &str) -> String {
    let mut output = String::with_capacity(input.len());
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z'
            | b'a'..=b'z'
            | b'0'..=b'9'
            | b'-'
            | b'_'
            | b'.'
            | b'!'
            | b'~'
            | b'*'
            | b'\''
            | b'('
            | b')' => output.push(byte as char),
            _ => output.push_str(&format!("%{byte:02X}")),
        }
    }
    output
}

fn has_control_char(value: &str) -> bool {
    value
        .chars()
        .any(|ch| ch <= '\u{1f}' || ch == '\u{7f}')
}

fn is_ipv6_literal(value: &str) -> bool {
    !value.is_empty()
        && value
            .chars()
            .all(|ch| ch.is_ascii_hexdigit() || ch == '.' || ch == ':')
}

fn parse_port(digits: &str) -> Option<u16> {
    if digits.is_empty() || !digits.chars().all(|ch| ch.is_ascii_digit()) {
        return None;
    }
    let port = digits.parse::<u32>().ok()?;
    if !(1..=65535).contains(&port) {
        return None;
    }
    Some(port as u16)
}

fn parse_ssh_destination(host: &str) -> Option<SshDestination> {
    let trimmed = host.trim();
    let has_scheme = trimmed
        .get(..6)
        .map(|prefix| prefix.eq_ignore_ascii_case("ssh://"))
        .unwrap_or(false);
    let without_scheme = if has_scheme { &trimmed[6..] } else { trimmed };
    let raw = if has_scheme && without_scheme.ends_with('/') {
        &without_scheme[..without_scheme.len() - 1]
    } else {
        without_scheme
    };
    if raw.is_empty()
        || raw.starts_with('-')
        || raw
            .chars()
            .any(|ch| ch.is_whitespace() || ch == '/' || ch == '\\')
    {
        return None;
    }
    let at = raw.rfind('@');
    if at == Some(0) {
        return None;
    }
    let (user, host_port) = match at {
        Some(index) => (Some(raw[..index].to_string()), &raw[index + 1..]),
        None => (None, raw),
    };
    if host_port.is_empty() || host_port.starts_with('-') {
        return None;
    }

    if host_port.contains('[') || host_port.contains(']') {
        let inner_start = host_port.find('[')?;
        if inner_start != 0 {
            return None;
        }
        let inner_end = host_port.find(']')?;
        let ipv6_host = &host_port[1..inner_end];
        if !ipv6_host.contains(':') || !is_ipv6_literal(ipv6_host) {
            return None;
        }
        let rest = &host_port[inner_end + 1..];
        if rest.is_empty() {
            return Some(SshDestination {
                user,
                host_name: ipv6_host.to_string(),
                port: None,
            });
        }
        let port_digits = rest.strip_prefix(':')?;
        return Some(SshDestination {
            user,
            host_name: ipv6_host.to_string(),
            port: Some(parse_port(port_digits)?),
        });
    }

    let Some(first_colon) = host_port.find(':') else {
        return Some(SshDestination {
            user,
            host_name: host_port.to_string(),
            port: None,
        });
    };
    if host_port[first_colon + 1..].contains(':') {
        return is_ipv6_literal(host_port).then(|| SshDestination {
            user,
            host_name: host_port.to_string(),
            port: None,
        });
    }
    let host_name = &host_port[..first_colon];
    let port_digits = &host_port[first_colon + 1..];
    if host_name.is_empty() {
        return None;
    }
    Some(SshDestination {
        user,
        host_name: host_name.to_string(),
        port: Some(parse_port(port_digits)?),
    })
}

pub fn build_remote_open_in_url(
    app_id: &str,
    host: &str,
    path: &str,
    line: Option<i64>,
    is_directory: Option<bool>,
) -> Result<String, String> {
    let Some((_, scheme)) = REMOTE_OPEN_SCHEMES
        .iter()
        .find(|(id, _)| *id == app_id)
    else {
        return Err(format!("unsupported remote open-in app: {app_id}"));
    };
    if host.len() > 512 || has_control_char(host) {
        return Err("invalid ssh destination".to_string());
    }
    let destination = parse_ssh_destination(host).ok_or_else(|| "invalid ssh destination".to_string())?;
    if !path.starts_with('/') || has_control_char(path) {
        return Err("invalid remote path".to_string());
    }
    if let Some(line_number) = line {
        if line_number < 1 {
            return Err("invalid line number".to_string());
        }
    }

    let encoded_path = path
        .split('/')
        .map(encode_uri_component)
        .collect::<Vec<_>>()
        .join("/");
    let user = destination.user.as_deref();
    let host_name = destination.host_name.as_str();
    let port = destination.port;
    let is_ipv6 = host_name.contains(':');

    if *scheme == "zed" {
        let zed_host = if is_ipv6 {
            format!("[{host_name}]")
        } else {
            encode_uri_component(host_name)
        };
        let user_prefix = user
            .map(|value| format!("{}@", encode_uri_component(value)))
            .unwrap_or_default();
        let port_suffix = port.map(|value| format!(":{value}")).unwrap_or_default();
        return Ok(format!(
            "zed://ssh/{user_prefix}{zed_host}{port_suffix}{encoded_path}"
        ));
    }

    let use_hex_authority = port.is_some()
        || is_ipv6
        || host_name.contains('+')
        || user.map(|value| value.contains('+')).unwrap_or(false);
    let authority = if use_hex_authority {
        let serialized = serde_json::to_string(&HexAuthority {
            host_name,
            user,
            port,
        })
        .map_err(|error| error.to_string())?;
        serialized
            .bytes()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>()
    } else {
        match user {
            Some(value) => format!("{value}@{host_name}"),
            None => host_name.to_string(),
        }
    };
    let suffix = if is_directory == Some(true) {
        "?windowId=_blank".to_string()
    } else {
        format!(":{}:1", line.unwrap_or(1))
    };
    Ok(format!(
        "{scheme}://vscode-remote/ssh-remote+{}{encoded_path}{suffix}",
        encode_uri_component(&authority)
    ))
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

    fn hex_text(value: &str) -> String {
        value.bytes().map(|byte| format!("{byte:02x}")).collect()
    }

    #[test]
    fn builds_remote_open_in_urls_like_the_desktop_bridge() {
        assert_eq!(
            build_remote_open_in_url(
                "vscode",
                "sample-remote-box",
                "/srv/sample-notes-app/notes.md",
                None,
                None,
            )
            .unwrap(),
            "vscode://vscode-remote/ssh-remote+sample-remote-box/srv/sample-notes-app/notes.md:1:1"
        );
        assert_eq!(
            build_remote_open_in_url(
                "vscode-insiders",
                "alice@dev.example.com",
                "/srv/notes.md",
                Some(12),
                None,
            )
            .unwrap(),
            "vscode-insiders://vscode-remote/ssh-remote+alice%40dev.example.com/srv/notes.md:12:1"
        );
        assert_eq!(
            build_remote_open_in_url(
                "cursor",
                "  ssh://alice@example.com/  ",
                "/home/alice/示例 目录/季度 规划 notes.md",
                None,
                None,
            )
            .unwrap(),
            "cursor://vscode-remote/ssh-remote+alice%40example.com/home/alice/%E7%A4%BA%E4%BE%8B%20%E7%9B%AE%E5%BD%95/%E5%AD%A3%E5%BA%A6%20%E8%A7%84%E5%88%92%20notes.md:1:1"
        );
        let authority = hex_text(r#"{"hostName":"example.com","user":"alice","port":2222}"#);
        assert_eq!(
            build_remote_open_in_url(
                "vscode",
                "ssh://alice@example.com:2222",
                "/srv/a.md",
                Some(5),
                None,
            )
            .unwrap(),
            format!("vscode://vscode-remote/ssh-remote+{authority}/srv/a.md:5:1")
        );
        assert_eq!(
            build_remote_open_in_url(
                "zed",
                "ssh://alice@dev.example.com:2222/",
                "/work/project/a b.ts",
                None,
                None,
            )
            .unwrap(),
            "zed://ssh/alice@dev.example.com:2222/work/project/a%20b.ts"
        );
        assert_eq!(
            build_remote_open_in_url(
                "zed",
                "alice@2001:db8::1",
                "/srv/a.md",
                None,
                None,
            )
            .unwrap(),
            "zed://ssh/alice@[2001:db8::1]/srv/a.md"
        );
        assert_eq!(
            build_remote_open_in_url(
                "vscode",
                "alice@dev.example.com",
                "/srv/sample-notes-app",
                None,
                Some(true),
            )
            .unwrap(),
            "vscode://vscode-remote/ssh-remote+alice%40dev.example.com/srv/sample-notes-app?windowId=_blank"
        );
    }

    #[test]
    fn rejects_invalid_remote_open_in_inputs() {
        for (app_id, host, path, line) in [
            ("finder", "sol", "/work/a.md", None),
            ("vscode", "   ", "/work/a.md", None),
            ("vscode", "ssh://-oProxyCommand=evil", "/work/a.md", None),
            ("vscode", "alice@dev\nbox", "/work/a.md", None),
            ("vscode", "ssh://example.com:70000", "/work/a.md", None),
            ("vscode", "sol", "notes.md", None),
            ("vscode", "sol", "C:\\work\\a.md", None),
            ("vscode", "sol", "/work/a\0b.md", None),
            ("vscode", "sol", "/work/a.md", Some(0)),
        ] {
            assert!(
                build_remote_open_in_url(app_id, host, path, line, None).is_err(),
                "expected rejection for {app_id} {host} {path} {line:?}"
            );
        }
    }

    #[test]
    fn sanitizes_save_file_names() {
        assert_eq!(
            crate::commands::sanitize_save_file_name("../unsafe/report.png"),
            "report.png"
        );
        assert_eq!(crate::commands::sanitize_save_file_name(".."), "download");
    }
}
