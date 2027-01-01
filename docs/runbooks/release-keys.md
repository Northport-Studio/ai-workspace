# Release keys and where updates come from

Who may publish a build that installed copies of Yard accept, and how each
install finds its updates. The release steps themselves are in
[deploy.md → Yard for desktop](../deploy.md#yard-for-desktop) and at the top of
`.github/workflows/release.yml`. No key is in the repository; each private
half is a secret of the release workflow only.

## The keys

| Key | Signs | Private half | Public half | Checked by |
| --- | --- | --- | --- | --- |
| Runner release key (Ed25519) | Each runner archive's name and SHA-256 (`manifest.json`) | Secret `YARD_RELEASE_SIGNING_KEY` (PKCS#8, base64 DER) | `RELEASE_PUBLIC_KEYS` in `packages/shared/src/release-signing.ts` | Runners that update by themselves (the desktop app's), `apps/runner/src/desktop-update.ts` |
| Desktop updater key (minisign, Tauri) | The app's updater bundles (`*.app.tar.gz`, `*.nsis.zip`, `*.AppImage`), as `.sig` files listed in `latest.json` | Secret `TAURI_SIGNING_PRIVATE_KEY`, with `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Repository variable `TAURI_UPDATER_PUBKEY`, built into the app (`scripts/release/desktop.ts` passes it as `plugins.updater.pubkey`) | The desktop app before it installs a build of itself |
| Apple Developer ID, Windows Authenticode | The installers, for the operating system | Secrets `APPLE_*`, `WINDOWS_CERTIFICATE*` | Apple and the certificate authority | macOS Gatekeeper, Windows SmartScreen |

`apps/desktop/src-tauri/tauri.conf.json` holds `SET_BY_RELEASE_PIPELINE` as
its `pubkey`. That is a placeholder, not a key: a build made without
`TAURI_UPDATER_PUBKEY` (a dev build, `bun run release build desktop` on a
laptop without the variable) can never verify an update, so it never
updates itself. Only release builds update.

### Making the keys (once)

- Runner: `openssl genpkey -algorithm ed25519 -outform DER | base64` gives
  the secret; `openssl pkey -inform DER -pubout -outform DER | base64` on the
  same key gives the line for `RELEASE_PUBLIC_KEYS`.
- Desktop: `bunx @tauri-apps/cli signer generate -w yard-updater.key`. The
  file's contents are `TAURI_SIGNING_PRIVATE_KEY`, the password you chose is
  `_PASSWORD`, and the printed public key is `TAURI_UPDATER_PUBKEY`. Keep the
  private file in the team's password manager, not on a laptop.

### Rotating

- Runner: add the new public key to `RELEASE_PUBLIC_KEYS`, ship a release
  signed with the old key (runners now trust both), then switch the secret.
  Remove the old public key a release later.
- Desktop: the app trusts exactly one key, the one it was built with. Ship
  one last release signed with the old private key whose build carries the
  new public key (`TAURI_UPDATER_PUBKEY` = new, `TAURI_SIGNING_PRIVATE_KEY` =
  old), then switch the private key. An install that skips that release has
  to be reinstalled by hand, so leave it out for a few weeks first.
- A leaked key: remove it at once (runner: from `RELEASE_PUBLIC_KEYS`;
  desktop: rotate as above), and pull any release it signed.

## Where each install looks for updates

The desktop app follows the server in use (Settings › Server), through
`updateFeed` in `packages/shared/src/desktop.ts`, which the window sends to the
shell (`set_update_feed` in `src-tauri/src/main.rs`):

| Server in use | The app asks | Notes |
| --- | --- | --- |
| Yard online | `https://api.useyard.app/v1/desktop/latest/latest.json` | The default, also in `tauri.conf.json`. |
| This computer | The same official feed | A local `yard server` publishes no desktop builds. |
| Your own server (https) | `<its API>/v1/desktop/latest/latest.json` | The server serves its own published builds (`RELEASE_STORE`, `DESKTOP_RELEASES_REPO`), or, with none, passes the official `latest.json` on unchanged (`UpstreamDesktopFeed` in `apps/api/src/lib/desktop-releases.ts`, production only, kept 10 minutes). |
| Your own server over plain http | The official feed | The updater refuses http. |

Whichever feed answers, the app installs only a build whose signature
matches the public key it was built with; a server can withhold updates but
cannot hand out its own build. A self-hosted team that builds its own
desktop app uses its own desktop updater key and publishes to its own
server.

Runners take their updates from the server they are connected to
(`/v1/runner/releases`) and, when they update by themselves, install only
archives signed with a key in `RELEASE_PUBLIC_KEYS`.

**Settings › About** in the desktop app shows where updates come from, the
last check (automatic every 6 hours, or **Check for updates**) and its
result.
