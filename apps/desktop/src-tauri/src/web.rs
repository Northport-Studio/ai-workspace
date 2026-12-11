// The web app in the window: a second webview on the server's web origin (`https://useyard.app`, or the web origin of the
// server chosen in the window), next to the local UI that `yard desktop` serves. docs/decisions/029-desktop-hosts-the-web-app.md says why.
//
// What this file decides, as plain functions so `cargo test` covers them:
// - which web origins the shell agrees to load (`parse_origin`);
// - where the web webview may navigate (`navigation`): its own origin, the API's sign-in pages and GitHub's OAuth pages
//   stay in the window, everything else opens in the system browser;
// - which page may call the bridge (`bridge_capability`): only the web origin, and only the bridge's own commands.

use serde::{Deserialize, Serialize};
use tauri::ipc::CapabilityBuilder;
use tauri::Url;

/// The web webview's label. The local UI's webview is "main".
pub const WEB: &str = "web";

/// The bridge's commands: what a page of the web origin may call, and nothing else (no `core:default`, no shell).
pub const BRIDGE_PERMISSIONS: [&str; 3] = ["allow-desktop-info", "allow-open-runner-screen", "allow-connect-start"];

/// A web origin the shell agrees to load: https anywhere, http only on this computer (a server run here, or a dev
/// server). Path, query and fragment are dropped: the webview starts at the origin's root.
pub fn parse_origin(text: &str) -> Result<Url, String> {
    let url = Url::parse(text.trim()).map_err(|_| format!("Not a web address: {text}"))?;
    let host = url.host_str().unwrap_or("");
    let local = host == "localhost" || host == "127.0.0.1" || host == "[::1]" || host.ends_with(".localhost");
    match url.scheme() {
        "https" => {}
        "http" if local => {}
        _ => return Err(format!("The web app must be served over https: {text}")),
    }
    if host.is_empty() || !url.username().is_empty() || url.password().is_some() {
        return Err(format!("Not a web origin: {text}"));
    }
    Url::parse(&url.origin().ascii_serialization()).map_err(|e| e.to_string())
}

/// Where a navigation of the web webview goes.
#[derive(Debug, PartialEq, Eq)]
pub enum Navigation {
    /// Stays in the window.
    Stay,
    /// Opens in the system browser instead.
    Browser,
    /// Refused outright (a scheme the system browser should not be handed either).
    Refuse,
}

fn same_origin(a: &Url, b: &Url) -> bool {
    a.origin() == b.origin()
}

/// The web origin itself stays, and so do the two hops of a sign-in that the web app sends the page through: the API's
/// own pages (`/v1/auth/…`, which redirect back to the web origin) and GitHub's OAuth pages. A link to anything else,
/// http or https, opens in the system browser; `about:blank` and `blob:`/`data:` that a page uses for itself stay; any
/// other scheme is refused.
pub fn navigation(web: &Url, api: Option<&Url>, to: &Url) -> Navigation {
    match to.scheme() {
        "http" | "https" => {}
        "about" | "blob" | "data" => return Navigation::Stay,
        _ => return Navigation::Refuse,
    }
    if same_origin(web, to) {
        return Navigation::Stay;
    }
    if let Some(api) = api {
        if same_origin(api, to) && to.path().starts_with("/v1/auth/") {
            return Navigation::Stay;
        }
    }
    if to.scheme() == "https" && to.host_str() == Some("github.com") && (to.path().starts_with("/login") || to.path().starts_with("/sessions/")) {
        return Navigation::Stay;
    }
    Navigation::Browser
}

/// The capability that lets the web origin call the bridge: the web webview only, pages of that origin only.
pub fn bridge_capability(web: &Url) -> CapabilityBuilder {
    let mut cap = CapabilityBuilder::new("web-bridge").local(false).webview(WEB).remote(remote_pattern(web));
    for p in BRIDGE_PERMISSIONS {
        cap = cap.permission(p);
    }
    cap
}

/// `https://useyard.app/*`: every page of the origin, no other origin (the pattern is matched against the whole URL).
pub fn remote_pattern(web: &Url) -> String {
    format!("{}/*", web.origin().ascii_serialization())
}

/// What the web app asks the shell (`desktop_info`), as the local UI last told it (`set_desktop_info`). Never a key or
/// a token: the window's key stays in the local UI's fragment, the runner's token with the runner.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DesktopInfo {
    pub version: String,
    pub runner_id: Option<String>,
    pub api_origin: String,
    pub local_direct: Option<String>,
}

impl DesktopInfo {
    /// Only what the bridge may hand out: an API origin that is an origin, a local direct address on 127.0.0.1.
    pub fn checked(mut self) -> Self {
        self.api_origin = Url::parse(&self.api_origin).map(|u| u.origin().ascii_serialization()).unwrap_or_default();
        self.local_direct = self.local_direct.filter(|a| {
            Url::parse(a).map(|u| u.scheme() == "http" && u.host_str() == Some("127.0.0.1") && u.port().is_some()).unwrap_or(false)
        });
        self.runner_id = self.runner_id.filter(|id| !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'));
        self
    }
}

/// A page of the web origin to open (`web_show`'s `path`, e.g. `/setup`): a path on that origin, never another site
/// (`//host`, a backslash, a scheme).
pub fn page_url(web: &Url, path: &str) -> Option<Url> {
    if !path.starts_with('/') || path.starts_with("//") || path.contains('\\') || path.len() > 500 {
        return None;
    }
    let url = web.join(path).ok()?;
    (url.origin() == web.origin()).then_some(url)
}

/// `connect_start`'s answer: the code the page approves (`POST /v1/connect/{code}/approve`) and when it expires.
/// Never the device token: that stays with `yard connect`.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConnectCode {
    pub code: String,
    pub expires_at: String,
}

impl ConnectCode {
    /// A device code as the API makes them (letters, digits and a dash) and a time: nothing else passes to the page.
    pub fn checked(self) -> Option<Self> {
        let code_ok = !self.code.is_empty() && self.code.len() <= 20 && self.code.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '-');
        let time_ok = !self.expires_at.is_empty() && self.expires_at.len() <= 40 && self.expires_at.chars().all(|c| c.is_ascii_alphanumeric() || ":.-+".contains(c));
        (code_ok && time_ok).then_some(self)
    }
}

/// The runner screens a page may switch to (`open_runner_screen`), as the local UI names them, and "yard" for the
/// web app itself (the tray's "Open Yard").
pub fn runner_screen(name: &str) -> Option<&'static str> {
    match name {
        "overview" => Some("computer"),
        "workspaces" => Some("workspaces"),
        "control" => Some("control"),
        "activity" => Some("activity"),
        "logs" => Some("logs"),
        "settings" => Some("settings"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn pages() {
        let web = u("https://useyard.app/");
        assert_eq!(page_url(&web, "/setup").unwrap().as_str(), "https://useyard.app/setup");
        assert_eq!(page_url(&web, "/signin?from=desktop").unwrap().as_str(), "https://useyard.app/signin?from=desktop");
        assert!(page_url(&web, "//evil.example/x").is_none());
        assert!(page_url(&web, "/\\evil.example").is_none());
        assert!(page_url(&web, "https://evil.example/").is_none());
        assert!(page_url(&web, "setup").is_none());
    }

    #[test]
    fn connect_codes() {
        let ok = ConnectCode { code: "ABCD-2345".into(), expires_at: "2026-12-11T14:00:00.000Z".into() };
        assert_eq!(ok.clone().checked(), Some(ok));
        assert!(ConnectCode { code: "abc<script>".into(), expires_at: "2026-12-11T14:00:00Z".into() }.checked().is_none());
        assert!(ConnectCode { code: "ABCD".into(), expires_at: "x'); alert(1".into() }.checked().is_none());
    }

    #[test]
    fn origins() {
        assert_eq!(parse_origin("https://useyard.app/").unwrap().as_str(), "https://useyard.app/");
        assert_eq!(parse_origin("https://yard.example.com/setup?x=1#y").unwrap().as_str(), "https://yard.example.com/");
        assert_eq!(parse_origin("http://localhost:5173").unwrap().as_str(), "http://localhost:5173/");
        assert!(parse_origin("http://yard.example.com").is_err());
        assert!(parse_origin("file:///etc/passwd").is_err());
        assert!(parse_origin("https://a:b@useyard.app").is_err());
        assert!(parse_origin("javascript:alert(1)").is_err());
    }

    #[test]
    fn navigation_lock() {
        let web = u("https://useyard.app");
        let api = u("https://api.useyard.app");
        let nav = |to: &str| navigation(&web, Some(&api), &u(to));
        assert_eq!(nav("https://useyard.app/acme/ws/project"), Navigation::Stay);
        assert_eq!(nav("https://api.useyard.app/v1/auth/github?from=desktop"), Navigation::Stay);
        assert_eq!(nav("https://api.useyard.app/v1/workspaces"), Navigation::Browser);
        assert_eq!(nav("https://github.com/login/oauth/authorize?client_id=x"), Navigation::Stay);
        assert_eq!(nav("https://github.com/acme/repo"), Navigation::Browser);
        assert_eq!(nav("https://useyard.app.evil.com/"), Navigation::Browser);
        assert_eq!(nav("http://useyard.app/"), Navigation::Browser);
        assert_eq!(nav("https://preview-abc.useyard.app/"), Navigation::Browser);
        assert_eq!(nav("about:blank"), Navigation::Stay);
        assert_eq!(nav("file:///etc/passwd"), Navigation::Refuse);
        assert_eq!(nav("yard://x"), Navigation::Refuse);
    }

    #[test]
    fn capability_is_the_web_origin_only() {
        assert_eq!(remote_pattern(&u("https://useyard.app/setup")), "https://useyard.app/*");
        assert_eq!(remote_pattern(&u("http://localhost:5173")), "http://localhost:5173/*");
        let cap = bridge_capability(&u("https://yard.example.com"));
        let tauri::utils::acl::capability::CapabilityFile::Capability(built) = tauri::ipc::RuntimeCapability::build(cap) else {
            panic!("one capability");
        };
        assert!(!built.local);
        let text = serde_json::to_string(&built).unwrap();
        assert!(text.contains("https://yard.example.com/*"), "{text}");
        assert!(text.contains("\"web\""), "{text}");
        assert!(!text.contains("core:default"), "{text}");
        assert!(text.contains("allow-desktop-info"), "{text}");
    }

    #[test]
    fn info_hands_out_only_origins() {
        let info = DesktopInfo {
            version: "0.68.0".into(),
            runner_id: Some("run_abc123".into()),
            api_origin: "https://api.useyard.app/v1/x".into(),
            local_direct: Some("http://127.0.0.1:41234".into()),
        }
        .checked();
        assert_eq!(info.api_origin, "https://api.useyard.app");
        assert_eq!(info.local_direct.as_deref(), Some("http://127.0.0.1:41234"));
        let bad = DesktopInfo { local_direct: Some("http://evil.com:80".into()), runner_id: Some("../x".into()), ..Default::default() }.checked();
        assert_eq!(bad.local_direct, None);
        assert_eq!(bad.runner_id, None);
    }

    #[test]
    fn screens() {
        assert_eq!(runner_screen("overview"), Some("computer"));
        assert_eq!(runner_screen("logs"), Some("logs"));
        assert_eq!(runner_screen("<script>"), None);
    }
}
