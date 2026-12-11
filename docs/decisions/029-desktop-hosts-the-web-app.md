# 29. Yard for desktop hosts the web app; local direct runner path

**Decision.** The desktop window shows the real web app (`https://useyard.app`, or the chosen server's web origin)
in a second webview next to the local `yard desktop` UI, with a slim rail to switch between **Yard** and **This
computer**. People sign in inside that webview, not in the system browser. The web page talks to the shell only
through a small bridge scoped to its origin. Workspace traffic that the runner can serve itself (terminals, files,
logs) goes straight to a loopback listener on this computer ("local direct"), with the same Ed25519 tickets as direct
runner domains, and falls back to the relay.

## Why a second webview on the real origin

- **One sign-in.** A webview keeps its own cookie store. Signing in in the system browser would not reach the window,
  so people would sign in twice. Signing in inside the window, the session cookie (`yard_session`, persistent,
  first-party because web and API are same-site) is the window's own.
- **No API change for origins.** The page's origin is the real web origin, so `origin-guard.ts`, `WEB_ORIGINS` and
  CORS stay as they are. A `tauri://` origin would have needed an exception in each.
- **State kept.** Both webviews are children of one window (Tauri 2 `Window::add_child`, the `unstable` feature),
  switched by showing and hiding, so neither reloads when the rail switches.

## The web webview's limits

- **Navigation lock** (`apps/desktop/src-tauri/src/web.rs`). It stays on the web origin, the API's `/v1/auth/` paths
  (OAuth start and callback) and GitHub's sign-in pages. Any other http(s) link, `target=_blank` and `window.open`
  open in the system browser; other schemes are refused. Previews open in the system browser.
- **Bridge.** A capability added at run time (`web-bridge`) for the `web` webview and `<web origin>/*` only, with two
  commands: `desktop_info` and `open_runner_screen` (phase 2 adds `connect_start`, behind a native confirm). No
  `core:default`, no shell plugin. Every command the app defines needs a permission (`AppManifest::commands`), so a
  page of another origin can call none of them. `desktop_info` carries no key or token: the desktop `#key=` stays in
  the local webview and in Rust.
- **Devtools** only in debug builds.
- **Fallback.** If the web origin is unknown (a self-hosted server whose `/health` names no `webUrl` and whose API is
  not on an `api.` host), there is no web webview and the app works as before: the device code opens in the system
  browser.

Before this change the local UI's capability allowed only `set-tray`, so `set_auto_update` and `update_now` were
refused by Tauri's ACL. The local UI now has permissions for each command it calls.

## Passkeys in the window

| Engine | Passkeys | Window |
| --- | --- | --- |
| WebView2 (Windows) | Windows Hello offers them to the app | shown |
| WKWebView (macOS) | only for an app with `com.apple.developer.associated-domains` = `webcredentials:useyard.app`, and the domain's `/.well-known/apple-app-site-association` naming the app's team and bundle id (`app.useyard.desktop`) | hidden |
| WebKitGTK (Linux) | no WebAuthn | hidden |

The web app hides passkey sign-in and the Security tab's passkey actions when it runs in the window on any system but
Windows (`apps/web/src/lib/desktop.ts`, `passkeysSupported()`). Email and password, codes and GitHub still work.

**macOS spike.** What turning passkeys on in the Mac app needs, and what is not done yet:

1. The entitlement above in a provisioning profile for the signed app (associated domains is a restricted
   entitlement: it needs a profile, not just the entitlements file). Tauri takes it through
   `bundle.macOS.entitlements`; the app is signed with Developer ID today, so a profile with the capability must be
   added to signing.
2. `apple-app-site-association` on `useyard.app` with `{"webcredentials":{"apps":["<TEAM>.app.useyard.desktop"]}}`.
   Self-hosted servers cannot be listed in the shipped entitlement, so passkeys stay hidden for them on a Mac.
3. A run on the oldest supported macOS to confirm that WKWebView then offers the platform authenticator for
   `useyard.app` and that the RP ID stays `useyard.app`.

Not run yet: this was built on Linux, and step 3 needs a Mac with the signed app. Until it is done passkeys stay
hidden on a Mac. A system-browser hand-off for passkeys is the other way out (spec phase 5).

## Local direct

Recorded with phase 3: see [security.md](../security.md#local-direct) and [architecture.md](../architecture.md).
