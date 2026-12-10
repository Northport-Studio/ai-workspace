// Yard Desktop's shell. Everything the window does is in TypeScript: the bundled `yard desktop` serves the window
// and its API on 127.0.0.1 (apps/server/src/desktop/). This file only starts it, opens a window on its address, keeps
// a tray icon, starts with the computer, and installs updates of itself without asking, unless the person turned
// automatic updates off in the window (Help & logs).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    fs,
    sync::atomic::{AtomicBool, Ordering},
    sync::Mutex,
    time::Duration,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_shell::{process::CommandChild, ShellExt};

/// The `yard desktop` this app started (the window's backend), stopped when the app quits or installs an update: left
/// running, it keeps `yard.exe` in the install folder open and the installer cannot replace it.
struct Backend(Mutex<Option<CommandChild>>);

fn stop_backend(app: &AppHandle) {
    if let Some(child) = app.try_state::<Backend>().and_then(|b| b.0.lock().ok().and_then(|mut c| c.take())) {
        let _ = child.kill();
    }
}

/// The window's "Automatic updates" switch, sent at every refresh (`tray()` in desktop.svelte.ts). The first check
/// waits a minute for it, so a switch turned off is honoured from the start.
static AUTO_UPDATE: AtomicBool = AtomicBool::new(true);
static AUTO_KNOWN: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn set_auto_update(on: bool) {
    AUTO_UPDATE.store(on, Ordering::Relaxed);
    AUTO_KNOWN.store(true, Ordering::Relaxed);
}

/// "Update now" with automatic updates off: the shell installs its newer build too, if there is one.
#[tauri::command]
async fn update_now(app: AppHandle) -> Result<(), String> {
    update_shell(&app).await.map_err(|e| e.to_string())
}

/// What the window says the tray shows (`trayState` in apps/desktop/src/lib/desktop.svelte.ts).
#[tauri::command]
fn set_tray(app: AppHandle, state: String) -> Result<(), String> {
    let text = match state.as_str() {
        "online" => "Yard: online",
        "working" => "Yard: agents working",
        "needs-you" => "Yard needs you",
        "paused" => "Yard: paused",
        _ => "Yard: offline",
    };
    if let Some(tray) = app.tray_by_id("yard") {
        tray.set_tooltip(Some(text)).map_err(|e| e.to_string())?;
        // The title shows next to the icon in the macOS menu bar; elsewhere it is ignored.
        let _ = tray.set_title(if state == "needs-you" { Some("!") } else { None::<&str> });
    }
    Ok(())
}

fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// The shell's own update: checked at start and every 6 hours, installed without asking while automatic updates are
/// on (or at "Update now"). The runner updates itself
/// separately, signed builds only, while it is idle (apps/server/src/desktop-update.ts).
async fn update_shell(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    use tauri_plugin_updater::UpdaterExt;
    if let Some(update) = app.updater()?.check().await? {
        let bytes = update.download(|_, _| {}, || {}).await?;
        stop_backend(app);
        update.install(bytes)?;
        // Closing the window never stops workspaces: the runner is a service of its own.
        app.restart();
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .invoke_handler(tauri::generate_handler![set_tray, set_auto_update, update_now])
        .setup(|app| {
            // `yard desktop` writes where it listens and the window's key here (0600), then serves until the app quits.
            let port_file = app.path().app_cache_dir()?.join("window.json");
            fs::create_dir_all(port_file.parent().unwrap())?;
            let _ = fs::remove_file(&port_file);
            let ui = app.path().resolve("dist", tauri::path::BaseDirectory::Resource)?;
            let (_events, child) = app
                .shell()
                .sidecar("yard")?
                .args(["desktop", "--ui", &ui.to_string_lossy(), "--port-file", &port_file.to_string_lossy()])
                .spawn()?;
            app.manage(Backend(Mutex::new(Some(child))));

            let mut address = None;
            for _ in 0..150 {
                if let Ok(text) = fs::read_to_string(&port_file) {
                    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
                        if let (Some(url), Some(key)) = (v["url"].as_str(), v["key"].as_str()) {
                            // The key travels in the fragment, which no request sends.
                            address = Some(format!("{url}/#key={key}"));
                            break;
                        }
                    }
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            let address = address.ok_or("yard desktop did not start")?;
            let hidden = std::env::args().any(|a| a == "--hidden");
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(address.parse()?))
                .title("Yard Desktop")
                .inner_size(1040.0, 760.0)
                .min_inner_size(400.0, 560.0)
                .visible(!hidden)
                .build()?;

            let open = MenuItem::with_id(app, "open", "Open Yard", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit (workspaces keep running)", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            TrayIconBuilder::with_id("yard")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Yard Desktop")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;

            {
                use tauri_plugin_autostart::ManagerExt;
                let _ = app.autolaunch().enable();
            }

            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                for _ in 0..60 {
                    if AUTO_KNOWN.load(Ordering::Relaxed) {
                        break;
                    }
                    tokio::time::sleep(Duration::from_secs(1)).await;
                }
                loop {
                    if AUTO_UPDATE.load(Ordering::Relaxed) {
                        let _ = update_shell(&handle).await;
                    }
                    tokio::time::sleep(Duration::from_secs(6 * 3600)).await;
                }
            });
            Ok(())
        })
        // Closing the window hides it; the tray brings it back.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .build(tauri::generate_context!())
        .expect("Yard Desktop did not start")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                stop_backend(app);
            }
        });
}
