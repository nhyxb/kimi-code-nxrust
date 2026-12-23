use crate::win32::process_inspect::{find_descendant_processes, snapshot_processes};
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

const DEFAULT_COLS: u16 = 80;
const DEFAULT_ROWS: u16 = 24;
const MAX_DIMENSION: u16 = 500;
const MAX_INPUT_BYTES: usize = 1_000_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeTerminalSshTarget {
    pub host: String,
    pub identity_file: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeTerminalCreateOptions {
    pub cwd: Option<String>,
    pub cols: Option<u16>,
    pub rows: Option<u16>,
    pub ssh: Option<NativeTerminalSshTarget>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeTerminalInfo {
    pub id: String,
    pub shell: String,
    pub cwd: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalProcessInfo {
    pub pid: u32,
    pub binary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalActivity {
    pub id: String,
    pub state: String,
    pub binary: String,
    pub cwd: String,
    pub processes: Vec<TerminalProcessInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TerminalOutputEvent {
    id: String,
    data: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TerminalExitEvent {
    id: String,
    exit_code: Option<i32>,
}

struct TerminalSession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    shell_binary: String,
    cwd: String,
    child_pid: Option<u32>,
    killer: Box<dyn portable_pty::ChildKiller + Send + Sync>,
}

pub struct TerminalManager {
    sessions: Arc<Mutex<HashMap<String, TerminalSession>>>,
}

impl Default for TerminalManager {
    fn default() -> Self {
        Self::new()
    }
}

pub fn clamp_dimension(value: Option<u16>, fallback: u16) -> u16 {
    value.unwrap_or(fallback).clamp(1, MAX_DIMENSION)
}

pub fn resolve_default_windows_shell() -> String {
    let program_files =
        std::env::var("ProgramFiles").unwrap_or_else(|_| r"C:\Program Files".to_string());
    let pwsh_default = PathBuf::from(&program_files)
        .join("PowerShell")
        .join("7")
        .join("pwsh.exe");
    if pwsh_default.is_file() {
        return pwsh_default.to_string_lossy().into_owned();
    }
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join("pwsh.exe");
            if candidate.is_file() {
                return candidate.to_string_lossy().into_owned();
            }
        }
    }
    let system_root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string());
    let powershell = PathBuf::from(&system_root)
        .join("System32")
        .join("WindowsPowerShell")
        .join("v1.0")
        .join("powershell.exe");
    if powershell.is_file() {
        return powershell.to_string_lossy().into_owned();
    }
    std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".to_string())
}

pub fn resolve_ssh_executable() -> String {
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join("ssh.exe");
            if candidate.is_file() {
                return candidate.to_string_lossy().into_owned();
            }
        }
    }
    let system_root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string());
    let openssh = PathBuf::from(&system_root)
        .join("System32")
        .join("OpenSSH")
        .join("ssh.exe");
    if openssh.is_file() {
        return openssh.to_string_lossy().into_owned();
    }
    let program_files =
        std::env::var("ProgramFiles").unwrap_or_else(|_| r"C:\Program Files".to_string());
    let git_ssh = PathBuf::from(&program_files)
        .join("Git")
        .join("usr")
        .join("bin")
        .join("ssh.exe");
    if git_ssh.is_file() {
        return git_ssh.to_string_lossy().into_owned();
    }
    "ssh.exe".to_string()
}

fn sh_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

pub fn build_ssh_args(ssh: &NativeTerminalSshTarget, cwd: Option<&str>) -> Vec<String> {
    let mut args = vec![
        "-t".to_string(),
        "-o".to_string(),
        "ServerAliveInterval=15".to_string(),
        "-o".to_string(),
        "ServerAliveCountMax=3".to_string(),
        "-o".to_string(),
        "StrictHostKeyChecking=accept-new".to_string(),
    ];
    if let Some(ref key) = ssh.identity_file {
        if !key.is_empty() {
            args.push("-i".to_string());
            args.push(key.clone());
        }
    }
    args.push("--".to_string());
    args.push(ssh.host.clone());
    if let Some(remote_dir) = cwd.filter(|s| !s.is_empty()) {
        args.push(format!(
            "cd {} && exec ${{SHELL:-/bin/sh}} -l",
            sh_quote(remote_dir)
        ));
    }
    args
}

impl TerminalManager {
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn create(
        &self,
        app: &AppHandle,
        opts: NativeTerminalCreateOptions,
    ) -> Result<NativeTerminalInfo, String> {
        let cols = clamp_dimension(opts.cols, DEFAULT_COLS);
        let rows = clamp_dimension(opts.rows, DEFAULT_ROWS);

        let fallback_cwd = dirs::home_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .to_string_lossy()
            .into_owned();
        let cwd = opts
            .cwd
            .as_deref()
            .filter(|p| !p.is_empty() && Path::new(p).is_dir())
            .map(|p| p.to_string())
            .unwrap_or(fallback_cwd);

        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("openpty failed: {e}"))?;

        let (shell, mut cmd) = if let Some(ref ssh) = opts.ssh {
            if ssh.host.is_empty() || ssh.host.starts_with('-') {
                return Err("invalid ssh host".to_string());
            }
            let exe = resolve_ssh_executable();
            let mut c = CommandBuilder::new(&exe);
            for arg in build_ssh_args(ssh, opts.cwd.as_deref()) {
                c.arg(arg);
            }
            (exe, c)
        } else {
            let exe = resolve_default_windows_shell();
            let c = CommandBuilder::new(&exe);
            (exe, c)
        };

        cmd.cwd(&cwd);
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        cmd.env_remove("KIMI_CODE_REGION_MARKER");

        let mut child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("spawn terminal failed: {e}"))?;
        let child_pid = child.process_id();
        let killer = child.clone_killer();

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| format!("clone pty reader failed: {e}"))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| format!("take pty writer failed: {e}"))?;

        let shell_binary = Path::new(&shell)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(&shell)
            .to_string();

        let id = Uuid::new_v4().to_string();
        let session = TerminalSession {
            master: pair.master,
            writer,
            shell_binary,
            cwd: cwd.clone(),
            child_pid,
            killer,
        };

        {
            let mut map = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
            map.insert(id.clone(), session);
        }

        let out_id = id.clone();
        let out_app = app.clone();
        std::thread::spawn(move || {
            let mut buf = [0u8; 8192];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let text = String::from_utf8_lossy(&buf[..n]).into_owned();
                        let _ = out_app.emit(
                            "kimi:terminal-output",
                            TerminalOutputEvent {
                                id: out_id.clone(),
                                data: text,
                            },
                        );
                    }
                    Err(_) => break,
                }
            }
        });

        let exit_id = id.clone();
        let exit_app = app.clone();
        let sessions_ref = Arc::clone(&self.sessions);
        std::thread::spawn(move || {
            let exit_code = child.wait().ok().map(|status| status.exit_code() as i32);
            if let Ok(mut map) = sessions_ref.lock() {
                map.remove(&exit_id);
            }
            let _ = exit_app.emit(
                "kimi:terminal-exit",
                TerminalExitEvent {
                    id: exit_id,
                    exit_code,
                },
            );
        });

        Ok(NativeTerminalInfo { id, shell, cwd })
    }

    pub fn write_input(&self, id: &str, data: &str) -> Result<(), String> {
        if data.is_empty() || data.len() > MAX_INPUT_BYTES {
            return Ok(());
        }
        let mut map = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
        let Some(session) = map.get_mut(id) else {
            return Ok(());
        };
        session
            .writer
            .write_all(data.as_bytes())
            .and_then(|_| session.writer.flush())
            .map_err(|e| format!("terminal write failed: {e}"))
    }

    pub fn resize(&self, id: &str, cols: u16, rows: u16) -> Result<(), String> {
        let map = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
        let Some(session) = map.get(id) else {
            return Ok(());
        };
        session
            .master
            .resize(PtySize {
                rows: clamp_dimension(Some(rows), DEFAULT_ROWS),
                cols: clamp_dimension(Some(cols), DEFAULT_COLS),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("terminal resize failed: {e}"))
    }

    pub fn close(&self, id: &str) {
        let mut map = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(mut session) = map.remove(id) {
            let _ = session.killer.kill();
        }
    }

    pub fn close_all(&self) {
        let mut map = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
        for (_, mut session) in map.drain() {
            let _ = session.killer.kill();
        }
    }

    pub fn inspect(&self, ids: &[String]) -> Vec<TerminalActivity> {
        let map = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
        let procs = snapshot_processes();
        ids.iter()
            .map(|id| match map.get(id) {
                None => TerminalActivity {
                    id: id.clone(),
                    state: "exited".to_string(),
                    binary: String::new(),
                    cwd: String::new(),
                    processes: Vec::new(),
                },
                Some(session) => {
                    let descendants = session
                        .child_pid
                        .map(|pid| find_descendant_processes(pid, &procs))
                        .unwrap_or_default();
                    let processes: Vec<TerminalProcessInfo> = descendants
                        .into_iter()
                        .filter(|p| p.pid > 0)
                        .map(|p| TerminalProcessInfo {
                            pid: p.pid,
                            binary: p.name,
                        })
                        .collect();
                    let state = if processes.is_empty() {
                        "idle".to_string()
                    } else {
                        "busy".to_string()
                    };
                    let binary = processes
                        .last()
                        .map(|p| p.binary.clone())
                        .unwrap_or_else(|| session.shell_binary.clone());
                    TerminalActivity {
                        id: id.clone(),
                        state,
                        binary,
                        cwd: session.cwd.clone(),
                        processes,
                    }
                }
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_dimensions_to_safe_bounds() {
        assert_eq!(clamp_dimension(None, 80), 80);
        assert_eq!(clamp_dimension(Some(0), 80), 1);
        assert_eq!(clamp_dimension(Some(9999), 80), 500);
        assert_eq!(clamp_dimension(Some(120), 80), 120);
    }

    #[test]
    fn builds_ssh_args_with_escaped_remote_cwd() {
        let args = build_ssh_args(
            &NativeTerminalSshTarget {
                host: "dev@example.com".to_string(),
                identity_file: Some("~/.ssh/id_ed25519".to_string()),
            },
            Some("/srv/it's here"),
        );
        assert!(args.contains(&"-i".to_string()));
        assert!(args.contains(&"dev@example.com".to_string()));
        let last = args.last().expect("remote command");
        assert!(last.contains("'/srv/it'\\''s here'"));
    }

    #[test]
    fn reports_exited_activity_for_unknown_terminal_ids() {
        let mgr = TerminalManager::new();
        let list = mgr.inspect(&["missing-id".to_string()]);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].state, "exited");
        assert!(list[0].processes.is_empty());
    }
}
