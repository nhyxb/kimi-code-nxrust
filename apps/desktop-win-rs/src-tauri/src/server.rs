use crate::win32::job_object::ChildProcessJob;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use url::Url;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerEndpoint {
    pub origin: String,
    pub port: u16,
    pub token: String,
    pub embedded: bool,
}

#[derive(Debug, Deserialize)]
struct SidecarReadyMessage {
    origin: String,
    port: u16,
}

pub struct ServerSupervisor {
    job: Option<ChildProcessJob>,
    child: Mutex<Option<Child>>,
    endpoint: Mutex<Option<ServerEndpoint>>,
}

impl Default for ServerSupervisor {
    fn default() -> Self {
        Self::new()
    }
}

pub fn generate_launch_secret() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

pub fn resolve_kimi_home() -> PathBuf {
    if let Ok(explicit) = std::env::var("KIMI_SHARE_DIR") {
        if !explicit.trim().is_empty() {
            return PathBuf::from(explicit);
        }
    }
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".kimi")
}

pub fn read_persisted_server_token() -> Option<String> {
    let token_path = resolve_kimi_home().join("server.token");
    std::fs::read_to_string(token_path)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn build_renderer_url(
    base_url: &str,
    endpoint: &ServerEndpoint,
    onboarded: bool,
    vibrancy: bool,
) -> Result<String, String> {
    let mut url = Url::parse(base_url).map_err(|e| format!("invalid base renderer url: {e}"))?;
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("kimi_desktop", "1");
        pairs.append_pair("platform", "win32");
        pairs.append_pair("kimi_origin", &endpoint.origin);
        if onboarded {
            pairs.append_pair("kimi_onboarded", "1");
        }
        pairs.append_pair("kimi_vibrancy", if vibrancy { "1" } else { "0" });
    }
    if !endpoint.token.is_empty() {
        url.set_fragment(Some(&format!(
            "token={}",
            urlencoding_simple(&endpoint.token)
        )));
    }
    Ok(url.to_string())
}

fn urlencoding_simple(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn strip_verbatim_prefix(path: PathBuf) -> PathBuf {
    let raw = path.to_string_lossy();
    if let Some(rest) = raw.strip_prefix("\\\\?\\UNC\\") {
        return PathBuf::from(format!("\\\\{rest}"));
    }
    if let Some(rest) = raw.strip_prefix("\\\\?\\") {
        return PathBuf::from(rest);
    }
    path
}

pub fn resolve_sidecar_script(resource_dir: Option<&Path>) -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("KIMI_WINRS_SIDECAR_SCRIPT") {
        let p = strip_verbatim_prefix(PathBuf::from(explicit));
        if p.is_file() {
            return Some(p);
        }
    }
    if let Some(res) = resource_dir {
        let bundled = strip_verbatim_prefix(res.join("sidecar").join("kap-host.mjs"));
        if bundled.is_file() {
            return Some(bundled);
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for candidate in [
                dir.join("sidecar").join("kap-host.mjs"),
                dir.join("..")
                    .join("..")
                    .join("dist")
                    .join("sidecar")
                    .join("kap-host.mjs"),
                dir.join("..")
                    .join("..")
                    .join("..")
                    .join("dist")
                    .join("sidecar")
                    .join("kap-host.mjs"),
                dir.join("..")
                    .join("..")
                    .join("..")
                    .join("sidecar")
                    .join("kap-host.mjs"),
            ] {
                if candidate.is_file() {
                    return Some(strip_verbatim_prefix(candidate));
                }
            }
        }
    }
    let cwd_candidates = [
        PathBuf::from("apps/desktop-win-rs/dist/sidecar/kap-host.mjs"),
        PathBuf::from("apps/desktop-win-rs/sidecar/kap-host.mjs"),
        PathBuf::from("dist/sidecar/kap-host.mjs"),
        PathBuf::from("sidecar/kap-host.mjs"),
    ];
    cwd_candidates.into_iter().find(|p| p.is_file())
}

fn resolve_bundled_node_in(dir: &Path) -> Option<PathBuf> {
    [
        dir.join("node.exe"),
        dir.join("node").join("node.exe"),
        dir.join("sidecar").join("node.exe"),
    ]
    .into_iter()
    .find(|candidate| candidate.is_file())
    .map(strip_verbatim_prefix)
}

fn resolve_node_executable() -> String {
    if let Ok(explicit) = std::env::var("KIMI_NODE_BIN") {
        if !explicit.trim().is_empty() {
            return explicit;
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            if let Some(bundled) = resolve_bundled_node_in(dir) {
                return bundled.to_string_lossy().into_owned();
            }
        }
    }
    "node".to_string()
}

impl ServerSupervisor {
    pub fn new() -> Self {
        Self {
            job: ChildProcessJob::new().ok(),
            child: Mutex::new(None),
            endpoint: Mutex::new(None),
        }
    }

    pub fn current_endpoint(&self) -> Option<ServerEndpoint> {
        self.endpoint
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    pub async fn ensure_started(
        &self,
        resource_dir: Option<&Path>,
        web_assets_dir: Option<&Path>,
        extra_cors: &[String],
        env_overrides: &std::collections::HashMap<String, String>,
    ) -> Result<ServerEndpoint, String> {
        if let Some(existing) = self.current_endpoint() {
            return Ok(existing);
        }

        if let Ok(external) = std::env::var("KIMI_SERVER_URL") {
            let trimmed = external.trim().trim_end_matches('/');
            if !trimmed.is_empty() {
                let parsed =
                    Url::parse(trimmed).map_err(|e| format!("invalid KIMI_SERVER_URL: {e}"))?;
                let endpoint = ServerEndpoint {
                    origin: trimmed.to_string(),
                    port: parsed.port_or_known_default().unwrap_or(58627),
                    token: std::env::var("KIMI_SERVER_TOKEN")
                        .ok()
                        .filter(|s| !s.trim().is_empty())
                        .or_else(read_persisted_server_token)
                        .unwrap_or_default(),
                    embedded: false,
                };
                *self.endpoint.lock().unwrap_or_else(|e| e.into_inner()) = Some(endpoint.clone());
                return Ok(endpoint);
            }
        }

        let script = resolve_sidecar_script(resource_dir)
            .ok_or_else(|| "kap-host sidecar script not found (run pnpm --filter @nxrust/desktop-win-rs run build:sidecar)".to_string())?;
        let launch_secret = generate_launch_secret();
        let node_bin = resolve_node_executable();

        let mut cmd = Command::new(&node_bin);
        cmd.arg(&script)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("KIMI_WINRS_LAUNCH_SECRET", &launch_secret)
            .env("KIMI_WINRS_CORS_ORIGINS", extra_cors.join(","))
            .env("KIMI_CODE_REGION_MARKER", "off");

        if let Some(assets) = web_assets_dir {
            cmd.env("KIMI_WINRS_WEB_ASSETS_DIR", assets);
        }
        for (k, v) in env_overrides {
            cmd.env(k, v);
        }

        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("failed to spawn kap-host sidecar via '{node_bin}': {e}"))?;

        if let (Some(job), Some(pid)) = (&self.job, child.id()) {
            let _ = job.assign_pid(pid);
        }

        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "sidecar stdout unavailable".to_string())?;
        let stderr = child.stderr.take();
        let stderr_tail: Arc<Mutex<VecDeque<String>>> = Arc::new(Mutex::new(VecDeque::new()));

        if let Some(err_stream) = stderr {
            let tail = Arc::clone(&stderr_tail);
            tokio::spawn(async move {
                let mut lines = BufReader::new(err_stream).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    tracing::warn!(target: "kap_sidecar", "{line}");
                    if let Ok(mut buffer) = tail.lock() {
                        if buffer.len() >= 20 {
                            buffer.pop_front();
                        }
                        buffer.push_back(line);
                    }
                }
            });
        }

        let mut lines = BufReader::new(stdout).lines();
        let ready = tokio::time::timeout(std::time::Duration::from_secs(30), async {
            while let Ok(Some(line)) = lines.next_line().await {
                if let Some(payload) = line.strip_prefix("KIMI_WINRS_READY:") {
                    if let Ok(msg) = serde_json::from_str::<SidecarReadyMessage>(payload.trim()) {
                        return Ok(msg);
                    }
                } else {
                    tracing::info!(target: "kap_sidecar", "{line}");
                }
            }
            Err("kap-host sidecar exited before reporting ready".to_string())
        })
        .await;
        let ready = match ready {
            Ok(Ok(msg)) => msg,
            Ok(Err(message)) => {
                tokio::time::sleep(std::time::Duration::from_millis(120)).await;
                let tail = stderr_tail
                    .lock()
                    .map(|guard| guard.iter().cloned().collect::<Vec<_>>())
                    .unwrap_or_default();
                let detail = if tail.is_empty() {
                    String::new()
                } else {
                    format!("\nstderr:\n{}", tail.join("\n"))
                };
                return Err(format!(
                    "{message} (node: {node_bin}, script: {}){detail}",
                    script.display()
                ));
            }
            Err(_) => {
                return Err(format!(
                    "timed out waiting for kap-host sidecar (node: {node_bin}, script: {})",
                    script.display()
                ))
            }
        };

        tokio::spawn(async move {
            while let Ok(Some(line)) = lines.next_line().await {
                tracing::debug!(target: "kap_sidecar", "{line}");
            }
        });

        let endpoint = ServerEndpoint {
            origin: ready.origin,
            port: ready.port,
            token: launch_secret,
            embedded: true,
        };
        *self.child.lock().unwrap_or_else(|e| e.into_inner()) = Some(child);
        *self.endpoint.lock().unwrap_or_else(|e| e.into_inner()) = Some(endpoint.clone());
        Ok(endpoint)
    }

    pub fn shutdown_sync(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.start_kill();
            }
        }
        if let Ok(mut ep) = self.endpoint.lock() {
            *ep = None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn constructs_upstream_compatible_renderer_url() {
        let ep = ServerEndpoint {
            origin: "http://127.0.0.1:54321".to_string(),
            port: 54321,
            token: "abc_123-XYZ".to_string(),
            embedded: true,
        };
        let url = build_renderer_url("http://tauri.localhost/index.html", &ep, true, true)
            .expect("renderer url");
        assert!(url.contains("kimi_desktop=1"));
        assert!(url.contains("platform=win32"));
        assert!(url.contains("kimi_origin=http%3A%2F%2F127.0.0.1%3A54321"));
        assert!(!url.contains("kimi_embedded=1"));
        assert!(url.contains("kimi_onboarded=1"));
        assert!(url.ends_with("#token=abc_123-XYZ"));
    }

    #[test]
    fn generates_high_entropy_launch_secrets() {
        let a = generate_launch_secret();
        let b = generate_launch_secret();
        assert!(a.len() >= 40);
        assert_ne!(a, b);
    }

    #[test]
    fn prefers_a_bundled_node_next_to_the_executable() {
        let dir = tempfile::tempdir().expect("tempdir");
        assert_eq!(resolve_bundled_node_in(dir.path()), None);
        let node = dir.path().join("node.exe");
        std::fs::write(&node, b"stub").expect("write node stub");
        assert_eq!(resolve_bundled_node_in(dir.path()), Some(node));
    }

    #[test]
    fn strips_windows_verbatim_prefixes_before_spawning_node() {
        assert_eq!(
            strip_verbatim_prefix(PathBuf::from(r"\\?\C:\Apps\WinRS\sidecar\kap-host.mjs")),
            PathBuf::from(r"C:\Apps\WinRS\sidecar\kap-host.mjs")
        );
        assert_eq!(
            strip_verbatim_prefix(PathBuf::from(r"\\?\UNC\server\share\kap-host.mjs")),
            PathBuf::from(r"\\server\share\kap-host.mjs")
        );
        assert_eq!(
            strip_verbatim_prefix(PathBuf::from(r"C:\Apps\WinRS\node.exe")),
            PathBuf::from(r"C:\Apps\WinRS\node.exe")
        );
    }
}
