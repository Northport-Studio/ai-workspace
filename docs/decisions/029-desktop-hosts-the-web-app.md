# 29. Yard for desktop hosts the web app; local direct runner path

**Decision.** The desktop window shows the real web app (`https://useyard.app`, or the chosen server's web origin)
in a second webview next to the local `yard desktop` UI, with a slim rail to switch between **Yard** and **This
computer**. People sign in inside that webview, not in the system browser. The web page talks to the shell only
through a small bridge scoped to its origin. Workspace traffic that the runner can serve itself (terminals, files,
images, app logs, project previews) goes straight to a loopback listener on this computer ("local direct"), with the same Ed25519 tickets as direct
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
- **Bridge.** A capability added at run time (`web-bridge`) for the `web` webview and `<web origin>/*` only, with three
  commands: `desktop_info`, `open_runner_screen` and `connect_start` (see below). No
  `core:default`, no shell plugin. Every command the app defines needs a permission (`AppManifest::commands`), so a
  page of another origin can call none of them. `desktop_info` carries no key or token: the desktop `#key=` stays in
  the local webview and in Rust.
- **Devtools** only in debug builds.
- **Fallback.** If the web origin is unknown (a self-hosted server whose `/health` names no `webUrl` and whose API is
  not on an `api.` host), there is no web webview and the app works as before: the device code opens in the system
  browser.

Before this change the local UI's capability allowed only `set-tray`, so `set_auto_update` and `update_now` were
refused by Tauri's ACL. The local UI now has permissions for each command it calls.

## Connecting from the window

`connect_start` lets Get started connect the computer it runs in without the system browser:

1. The page calls `connect_start`. Rust passes it to the local UI (`yard:connect-start`), which starts
   `yard connect --confirm-file <data dir>/connect-confirm` through the backend (`POST /api/connect {embedded:true}`,
   no browser) and hands back the device code and its expiry (`connect_code`). Rust checks the code's shape and
   returns only `{code, expiresAt}`; no key, token or URL reaches the page.
2. The page opens `/connect?code=…&from=desktop`; the person approves as in a browser.
3. Approval alone does not finish. The CLI emits a `confirm` event naming the organizations and waits up to five
   minutes for the confirm file. The window switches to **This computer** and asks "Connect this computer to run
   workspaces for …?". Only **Connect** there writes `yes`; anything else (no, timeout) ends the connect with nothing
   saved.

So a script on the web origin can start a connect and show its code, but cannot finish one: that needs a press in
the local webview, which the web origin cannot reach (its capability allows neither `connect_code` nor any local
command).

The spec asked for a native confirm. No OS dialog crate (`rfd`, `tauri-plugin-dialog`) was available to this build,
so the confirm is the app's own screen in the local webview. It has the property that matters (outside the web page's
reach); swapping in an OS dialog later changes only where `yes` is pressed.

`/setup` uses `desktop_info().runnerId`: once this computer is connected and online, the Computer step is done and
the first workspace is placed on it. Without the bridge `/setup` is unchanged.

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
hidden on a Mac.

**Sign in with your browser.** Where passkeys are hidden, and for anyone who would rather, the window's sign-in page
offers "Sign in with your browser" (`apps/api/src/v1/handoff.ts`, `apps/web/src/lib/state/desktop-handoff.svelte.ts`).
It works like `yard login`'s device flow:

1. The window asks `POST /v1/auth/handoff/start` (no session, 20 an hour per address) for a short code, a secret that
   only the window keeps, and `<web>/desktop/signin?code=…`, which it opens in the system browser. It lasts ten
   minutes.
2. In the browser, signed in there with anything the browser supports (passkeys included), the person sees the code
   and the warning to confirm only a code their own Yard window shows, and confirms or denies it. Confirming is
   audited (`desktop_signin.approved`).
3. The window polls `POST /v1/auth/handoff` with the secret. Within a minute of the confirmation it gets a session of
   its own, once; the browser's session is never copied. A disabled account is refused at that point.

Only hashes of the code and the secret are stored (`sign_in_handoff`). API keys cannot use these routes. As with any
device flow, someone who gets a person to confirm a code they did not start gets a session: the code shown on both
sides and the warning are the defence.

## Local direct

- **Listener.** The runner of `yard desktop` starts a second direct server on `127.0.0.1:0` before its link, with a Host
  check, an Origin requirement and private-network preflights (`RUNNER_LOCAL_DIRECT`, on for desktop runners). Its
  port reaches the window through the control pipe's machine status (`localDirectPort`), not `window.json` as the plan
  said: the runner starts after the window file is written, and the status is already what `yard desktop` polls.
- **API.** The link hello says `localDirect: true`; the API keeps it in `runner.local_direct` (cleared when the runner
  goes offline) and `POST /v1/workspaces/{ws}/direct` with `local: true` returns a ticket with `url: null` and the
  runner's pinned device key, or 409 when the runner has no listener.
- **Page.** `directTicket` in `apps/web/src/lib/realtime/direct.ts` asks for a local ticket when the bridge's
  `desktop_info.localDirect` is set, checks `/.well-known/yard-runner` against the device key with WebCrypto Ed25519,
  and only then uses the listener. A failure backs off local for five minutes and goes on to the runner's own address
  or the relay.
- **Files.** Downloads (`saveFile`) and the preview's reads (`fetchFile`) in `apps/web/src/lib/files/download.ts` take
  a `file` ticket for the API's `/file` address and read `GET /files` on the listener, else the API. Uploads ask
  `POST /uploads` with `local: true`; the API answers `mode: "local"` with an `upload` ticket (a new purpose, not
  `file` as the plan said: a ticket that writes names its one path and size, and a read ticket stays read-only) and
  the relay URL as the fallback.
- **Images.** Workspace images shown with `<img src>` (canvas image blocks and their expanded view, the inbox, the
  library's preview, prototype screens) go through `localImageSrc` (`apps/web/src/lib/files/local-image.svelte.ts`):
  the file is read from the listener with a `file` ticket into a blob URL, at most four at a time, up to 30 MB, and
  the 200 latest are kept. Anything else, or a failure, uses the API address. A blob is kept per address for the
  page's life, so an image rewritten under the same name shows its old content until the page reloads. Images inside
  rendered markdown (chat, reports, section overviews) still load from the API.
- **Logs.** An app's log drawer streams from the runner that hosts the app with a `logs` ticket (local only; it names
  the app instance, and may be issued for a hosting runner that is not the workspace's). `GET /logs` answers
  newline-delimited JSON: the backlog (at most 500 lines), then lines as they are written, with a heartbeat every
  25 s, until the page stops reading (`apps/web/src/lib/apps/local-logs.ts`). Live lines still also arrive on the
  realtime channel; the drawer drops a line it has seen. When the app is on another computer the backlog comes from
  the API as before.
- **Previews.** A port of a project's box opens at `http://<port>-<project id>.localhost:<listener port>/`
  (`apps/runner/src/direct/local-preview.ts`) when the workspace runs on this computer. The page asks for a `preview`
  ticket (one project, one port, anyone who can see the workspace) and opens `/__yard/auth?ticket=…&next=…` on that
  host in the frame or a tab. The listener checks the ticket, uses it once, sets a host-only cookie (`HttpOnly`,
  `Secure`, `SameSite=None`, `Partitioned`, twelve hours) and redirects with no Referer. After that it asks the API
  again (`direct.recheck`) at most every 30 s, so someone removed from the workspace loses the preview as on the
  preview domain. Requests and WebSockets go to the box as published ports do; Yard's cookies are stripped both ways.
  The ticket is in the URL here, the one exception to "never in a URL": a frame or a tab cannot send a header. Any
  failure (another computer, no listener, a refused ticket) falls back to the API's preview domain.
- **Engines.** Not yet run: the WKWebView and WebKitGTK mixed-content spikes, and granting WebView2's local network
  access permission from the shell. Where an engine blocks the request, the proof fails and terminals use the relay.
  For previews, also unchecked on real systems: that `*.localhost` resolves to loopback in each engine and in the
  system browser a tab opens in (Safari on older macOS may not), and that the engines keep a `Secure`, `Partitioned`
  cookie on `http://*.localhost` inside the frame. Where they do not, the frame shows "Open this preview in a tab".

See [security.md](../security.md#local-direct) and [architecture.md](../architecture.md).
