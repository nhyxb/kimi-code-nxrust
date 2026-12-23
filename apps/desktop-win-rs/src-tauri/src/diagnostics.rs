use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedbackDiagnosticsArchive {
    pub bytes: Vec<u8>,
    pub filename: String,
    pub mime_type: String,
    pub size: usize,
}

#[derive(Debug, Clone)]
pub struct DiagnosticsLogger {
    logs_dir: PathBuf,
}

impl DiagnosticsLogger {
    pub fn new(logs_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&logs_dir);
        Self { logs_dir }
    }

    pub fn logs_dir(&self) -> &Path {
        &self.logs_dir
    }

    pub fn append_line(
        &self,
        stream: &str,
        level: &str,
        message: &str,
        detail: Option<&serde_json::Value>,
    ) {
        let _ = fs::create_dir_all(&self.logs_dir);
        let file_path = self.logs_dir.join(format!("{stream}.log"));
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(file_path) {
            let ts = Utc::now().to_rfc3339();
            let line = match detail {
                Some(d) => format!("[{ts}] [{level}] {message} | {d}\n"),
                None => format!("[{ts}] [{level}] {message}\n"),
            };
            let _ = file.write_all(line.as_bytes());
        }
    }

    pub fn collect_archive(
        &self,
        app_version: &str,
        extra_meta: &serde_json::Value,
    ) -> Result<FeedbackDiagnosticsArchive, String> {
        let mut buf = Cursor::new(Vec::<u8>::new());
        {
            let mut zip = ZipWriter::new(&mut buf);
            let options =
                SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

            let meta = serde_json::json!({
                "product": "Kimi Code Desktop (Windows Rust)",
                "version": app_version,
                "os": std::env::consts::OS,
                "arch": std::env::consts::ARCH,
                "collectedAt": Utc::now().to_rfc3339(),
                "runtime": extra_meta,
            });
            let meta_bytes = serde_json::to_vec_pretty(&meta).map_err(|e| e.to_string())?;
            zip.start_file("metadata.json", options)
                .map_err(|e| e.to_string())?;
            zip.write_all(&meta_bytes).map_err(|e| e.to_string())?;

            if let Ok(entries) = fs::read_dir(&self.logs_dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if !path.is_file() {
                        continue;
                    }
                    let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                        continue;
                    };
                    if !name.ends_with(".log")
                        && !name.ends_with(".txt")
                        && !name.ends_with(".json")
                    {
                        continue;
                    }
                    if let Ok(content) = fs::read(&path) {
                        let tail = if content.len() > 2 * 1024 * 1024 {
                            &content[content.len() - 2 * 1024 * 1024..]
                        } else {
                            &content[..]
                        };
                        let archive_name = format!("logs/{name}");
                        if zip.start_file(&archive_name, options).is_ok() {
                            let _ = zip.write_all(tail);
                        }
                    }
                }
            }
            zip.finish().map_err(|e| e.to_string())?;
        }
        let bytes = buf.into_inner();
        let size = bytes.len();
        let stamp = Utc::now().format("%Y%m%d-%H%M%S");
        Ok(FeedbackDiagnosticsArchive {
            bytes,
            filename: format!("kimi-code-win-rs-diagnostics-{stamp}.zip"),
            mime_type: "application/zip".to_string(),
            size,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn appends_logs_and_builds_valid_zip_archive() {
        let dir = tempdir().expect("tempdir");
        let logger = DiagnosticsLogger::new(dir.path().to_path_buf());
        logger.append_line("renderer", "info", "boot ok", None);
        logger.append_line(
            "main",
            "warn",
            "test detail",
            Some(&serde_json::json!({"port": 58627})),
        );

        let archive = logger
            .collect_archive("1.7.2", &serde_json::json!({"engine": "tauri-win-rs"}))
            .expect("collect");
        assert!(archive.size > 0);
        assert_eq!(archive.mime_type, "application/zip");
        assert!(archive.filename.ends_with(".zip"));

        let mut reader = zip::ZipArchive::new(Cursor::new(archive.bytes)).expect("valid zip");
        assert!(reader.by_name("metadata.json").is_ok());
        assert!(reader.by_name("logs/renderer.log").is_ok());
        assert!(reader.by_name("logs/main.log").is_ok());
    }
}
