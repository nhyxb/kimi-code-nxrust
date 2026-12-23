use serde::{Deserialize, Serialize};
use std::path::Path;
use url::Url;

pub const DEEP_LINK_SCHEME: &str = "kimi-code";
pub const CANARY_DEEP_LINK_SCHEME: &str = "kimi-code-canary";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "kebab-case")]
pub enum DeepLinkAction {
    AuthSuccess,
    OpenSession {
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    OpenWorkspace {
        root: String,
        #[serde(rename = "newChat", skip_serializing_if = "Option::is_none")]
        new_chat: Option<bool>,
    },
    PrPreview {
        pr: u32,
    },
}

fn valid_session_id(raw: &str) -> bool {
    let len = raw.len();
    (1..=128).contains(&len)
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn parse_pr_number(raw: &str) -> Option<u32> {
    if raw.is_empty() || raw.len() > 9 || raw.starts_with('0') {
        return None;
    }
    if !raw.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    raw.parse::<u32>().ok().filter(|&n| n > 0)
}

fn is_windows_or_posix_absolute(raw: &str) -> bool {
    if raw.contains('\0') {
        return false;
    }
    if Path::new(raw).is_absolute() {
        return true;
    }
    let bytes = raw.as_bytes();
    if bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/')
    {
        return true;
    }
    raw.starts_with("\\\\") || raw.starts_with('/')
}

pub fn parse_deep_link(raw_url: &str, allow_canary: bool) -> Option<DeepLinkAction> {
    if raw_url.contains("..") || raw_url.to_ascii_lowercase().contains("%2e") {
        return None;
    }
    let parsed = Url::parse(raw_url).ok()?;
    let scheme = parsed.scheme();

    if !parsed.username().is_empty() || parsed.password().is_some() || parsed.fragment().is_some() {
        return None;
    }

    if scheme == CANARY_DEEP_LINK_SCHEME {
        if !allow_canary {
            return None;
        }
        let host = parsed.host_str()?.to_ascii_lowercase();
        if host != "pr-preview" {
            return None;
        }
        if parsed.query().is_none() {
            let trimmed = parsed.path().strip_prefix('/')?;
            if trimmed.contains('/') {
                return None;
            }
            return Some(DeepLinkAction::PrPreview {
                pr: parse_pr_number(trimmed)?,
            });
        }
        if !parsed.path().is_empty() && parsed.path() != "/" {
            return None;
        }
        let pairs: Vec<(String, String)> = parsed
            .query_pairs()
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        if pairs.len() != 1 || pairs[0].0 != "pr" {
            return None;
        }
        return Some(DeepLinkAction::PrPreview {
            pr: parse_pr_number(&pairs[0].1)?,
        });
    }

    if scheme != DEEP_LINK_SCHEME {
        return None;
    }

    let host = parsed.host_str()?.to_ascii_lowercase();
    match host.as_str() {
        "auth" => {
            if parsed.path() == "/success" && parsed.query().is_none() {
                Some(DeepLinkAction::AuthSuccess)
            } else {
                None
            }
        }
        "sessions" => {
            if parsed.query().is_some() {
                return None;
            }
            let trimmed = parsed.path().strip_prefix('/')?;
            if trimmed.contains('/') || !valid_session_id(trimmed) {
                return None;
            }
            Some(DeepLinkAction::OpenSession {
                session_id: trimmed.to_string(),
            })
        }
        "open" => {
            if !parsed.path().is_empty() && parsed.path() != "/" {
                return None;
            }
            let mut root: Option<String> = None;
            let mut root_count = 0usize;
            let mut new_chat: Option<bool> = None;
            for (k, v) in parsed.query_pairs() {
                match k.as_ref() {
                    "root" => {
                        root_count += 1;
                        root = Some(v.into_owned());
                    }
                    "new" if v == "1" => {
                        new_chat = Some(true);
                    }
                    _ => return None,
                }
            }
            let root_path = root?;
            if root_count != 1 || !is_windows_or_posix_absolute(&root_path) {
                return None;
            }
            Some(DeepLinkAction::OpenWorkspace {
                root: root_path,
                new_chat,
            })
        }
        _ => None,
    }
}

pub fn extract_deep_link_from_args<'a, I>(args: I) -> Option<&'a str>
where
    I: IntoIterator<Item = &'a str>,
{
    args.into_iter().find(|arg| {
        let lower = arg.to_ascii_lowercase();
        lower.starts_with("kimi-code://") || lower.starts_with("kimi-code-canary://")
    })
}

pub fn is_safe_external_url(raw: &str) -> bool {
    match Url::parse(raw) {
        Ok(url) => matches!(url.scheme(), "http" | "https" | "mailto"),
        Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_auth_and_session_links() {
        assert_eq!(
            parse_deep_link("kimi-code://auth/success", false),
            Some(DeepLinkAction::AuthSuccess)
        );
        assert_eq!(
            parse_deep_link("kimi-code://sessions/sess_abc-123", false),
            Some(DeepLinkAction::OpenSession {
                session_id: "sess_abc-123".to_string()
            })
        );
        assert_eq!(
            parse_deep_link("kimi-code://sessions/../../etc", false),
            None
        );
        assert_eq!(parse_deep_link("kimi-code://auth/success?x=1", false), None);
    }

    #[test]
    fn parses_open_workspace_links_safely() {
        assert_eq!(
            parse_deep_link(
                "kimi-code://open?root=C%3A%5CUsers%5Cdev%5Crepo&new=1",
                false
            ),
            Some(DeepLinkAction::OpenWorkspace {
                root: r"C:\Users\dev\repo".to_string(),
                new_chat: Some(true),
            })
        );
        assert_eq!(
            parse_deep_link("kimi-code://open?root=relative/path", false),
            None
        );
        assert_eq!(
            parse_deep_link("kimi-code://open?root=C%3A%5Crepo&new=0", false),
            None
        );
    }

    #[test]
    fn parses_canary_pr_preview_only_when_allowed() {
        assert_eq!(
            parse_deep_link("kimi-code-canary://pr-preview/6278", false),
            None
        );
        assert_eq!(
            parse_deep_link("kimi-code-canary://pr-preview/6278", true),
            Some(DeepLinkAction::PrPreview { pr: 6278 })
        );
        assert_eq!(
            parse_deep_link("kimi-code-canary://pr-preview?pr=6805", true),
            Some(DeepLinkAction::PrPreview { pr: 6805 })
        );
        assert_eq!(
            parse_deep_link("kimi-code-canary://pr-preview/0", true),
            None
        );
    }

    #[test]
    fn rejects_unsafe_external_urls() {
        assert!(is_safe_external_url("https://kimi.com/code"));
        assert!(is_safe_external_url("http://127.0.0.1:58627"));
        assert!(is_safe_external_url("mailto:support@moonshot.cn"));
        assert!(!is_safe_external_url("file:///C:/Windows/System32/cmd.exe"));
        assert!(!is_safe_external_url("javascript:alert(1)"));
    }
}
