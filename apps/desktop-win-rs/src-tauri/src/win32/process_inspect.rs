use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProcessEntry {
    pub pid: u32,
    pub ppid: u32,
    pub name: String,
}

#[cfg(windows)]
pub fn snapshot_processes() -> Vec<ProcessEntry> {
    use std::mem::size_of;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    let mut out = Vec::new();
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return out;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let end = entry
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
                out.push(ProcessEntry {
                    pid: entry.th32ProcessID,
                    ppid: entry.th32ParentProcessID,
                    name,
                });
                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snapshot);
    }
    out
}

#[cfg(not(windows))]
pub fn snapshot_processes() -> Vec<ProcessEntry> {
    Vec::new()
}

const IGNORED_HELPER_PROCESSES: &[&str] = &["conhost.exe", "openconsole.exe", "csrss.exe"];

pub fn find_descendant_processes(root_pid: u32, entries: &[ProcessEntry]) -> Vec<ProcessEntry> {
    let mut children_by_ppid: HashMap<u32, Vec<&ProcessEntry>> = HashMap::new();
    for entry in entries {
        if entry.pid != entry.ppid {
            children_by_ppid.entry(entry.ppid).or_default().push(entry);
        }
    }

    let mut visited = HashSet::new();
    let mut stack = vec![root_pid];
    let mut found = Vec::new();

    while let Some(pid) = stack.pop() {
        if !visited.insert(pid) {
            continue;
        }
        if let Some(children) = children_by_ppid.get(&pid) {
            for child in children {
                let lower = child.name.to_ascii_lowercase();
                if !IGNORED_HELPER_PROCESSES.contains(&lower.as_str()) {
                    found.push((*child).clone());
                }
                stack.push(child.pid);
            }
        }
    }

    found
}

pub fn find_active_descendant_command(root_pid: u32, entries: &[ProcessEntry]) -> Option<String> {
    find_descendant_processes(root_pid, entries)
        .last()
        .map(|p| p.name.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_active_child_process_and_ignores_conhost() {
        let list = vec![
            ProcessEntry {
                pid: 100,
                ppid: 1,
                name: "pwsh.exe".to_string(),
            },
            ProcessEntry {
                pid: 101,
                ppid: 100,
                name: "conhost.exe".to_string(),
            },
            ProcessEntry {
                pid: 102,
                ppid: 100,
                name: "cargo.exe".to_string(),
            },
            ProcessEntry {
                pid: 103,
                ppid: 102,
                name: "rustc.exe".to_string(),
            },
        ];
        assert_eq!(
            find_active_descendant_command(100, &list).as_deref(),
            Some("rustc.exe")
        );

        let idle = vec![
            ProcessEntry {
                pid: 200,
                ppid: 1,
                name: "pwsh.exe".to_string(),
            },
            ProcessEntry {
                pid: 201,
                ppid: 200,
                name: "conhost.exe".to_string(),
            },
        ];
        assert_eq!(find_active_descendant_command(200, &idle), None);
    }
}
