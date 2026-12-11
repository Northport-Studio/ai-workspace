fn main() {
    // Every command of the app is listed here, so each needs a permission (permissions/*.toml) granted by a capability:
    // the local UI's (capabilities/default.json) or the web app's bridge, added at run time for the web origin only
    // (src/web.rs). A command that is not granted is refused, whatever page calls it.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "set_tray",
        "set_auto_update",
        "update_now",
        "web_show",
        "web_hide",
        "set_desktop_info",
        "desktop_info",
        "open_runner_screen", "connect_start", "connect_code",
    ])))
    .expect("tauri build");
}
