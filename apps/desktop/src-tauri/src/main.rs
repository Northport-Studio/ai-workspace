// Yard for desktop's shell. Everything the window does is in TypeScript: the bundled `yard desktop` serves the window
// and its API on 127.0.0.1 (apps/runner/src/desktop/). This file only starts it, opens a window on its address, keeps
// a tray icon (its menu: Open Yard, Open this machine, Pause/Resume runner, Run locally ▸, Playtest ▸, Check for
// updates, Quit; its icon: the Yard mark with the runner's state), starts with the computer, and installs updates of
// itself without asking, unless the person turned automatic updates off in the window (Settings). The app menu bar
// (Yard, File, Edit, View, Item, Agent, Window, Help) is the one the window sends (`set_menu`, from
// packages/shared/src/commands.ts); its clicks go back to the window, which opens the web app in the browser or, when
// "Open Yard in a window" is on, in a webview window "Yard" (`open_web`).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    fs,
    sync::atomic::{AtomicBool, Ordering},
    sync::Mutex,
    time::Duration,
};
use tauri::{
    image::Image,
    menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder,
    AppHandle, Manager, RunEvent, Wry, WebviewUrl, WebviewWindowBuilder, WindowEvent,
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
static AUTO_UPDATE: AtomicBool = AtomicBool::new(false);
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

/// Where the shell looks for its updates: the window sends it with every refresh, following the server in use
/// (`updateFeed` in packages/shared/src/desktop.ts: your own server's manifest, else the official one). Until then,
/// and for anything that is not an https manifest address, tauri.conf.json's official endpoint. The key that checks
/// each build's signature is the one the app was built with, whichever feed it came from.
static UPDATE_FEED: Mutex<Option<String>> = Mutex::new(None);

#[tauri::command]
fn set_update_feed(url: Option<String>) -> Result<(), String> {
    let Some(url) = url else {
        *UPDATE_FEED.lock().map_err(|e| e.to_string())? = None;
        return Ok(());
    };
    let parsed: tauri::Url = url.parse().map_err(|_| "not an address".to_string())?;
    if parsed.scheme() != "https" || !parsed.path().ends_with("/v1/desktop/latest/latest.json") || !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("updates come only from a Yard server's https manifest".into());
    }
    *UPDATE_FEED.lock().map_err(|e| e.to_string())? = Some(parsed.to_string());
    Ok(())
}

/// The last look for a newer build of the shell, as Settings › About shows it (`UpdateCheck` in desktop.ts).
static LAST_CHECK: Mutex<Option<serde_json::Value>> = Mutex::new(None);

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn feed_in_use() -> Option<String> {
    UPDATE_FEED.lock().ok().and_then(|f| f.clone())
}

fn note_check(feed: &Option<String>, result: &str, version: Option<String>, error: Option<String>) -> serde_json::Value {
    let check = serde_json::json!({
        "at": now_ms(),
        "feed": feed.clone().unwrap_or_else(|| "https://api.useyard.app/v1/desktop/latest/latest.json".into()),
        "result": result,
        "version": version,
        "error": error,
    });
    if let Ok(mut last) = LAST_CHECK.lock() {
        *last = Some(check.clone());
    }
    check
}

/// The updater for the feed in use. Signatures stay required: the builder keeps the configured public key.
fn shell_updater(app: &AppHandle, feed: &Option<String>) -> Result<tauri_plugin_updater::Updater, String> {
    use tauri_plugin_updater::UpdaterExt;
    if feed.is_none() {
        return Err("Online updates are disabled. Enable automatic updates for This computer, or use an HTTPS server in Settings → Server.".into());
    }
    let mut builder = app.updater_builder();
    if let Some(url) = feed {
        let url: tauri::Url = url.parse().map_err(|_| "not an address".to_string())?;
        builder = builder.endpoints(vec![url]).map_err(|e| e.to_string())?;
    }
    builder.build().map_err(|e| e.to_string())
}

/// "Check for updates" in Settings › About: asks the feed, installs nothing, and answers what it found.
#[tauri::command]
async fn check_updates(app: AppHandle) -> serde_json::Value {
    let feed = feed_in_use();
    let found = match shell_updater(&app, &feed) {
        Ok(updater) => updater.check().await.map_err(|e| e.to_string()),
        Err(e) => Err(e.to_string()),
    };
    match found {
        Ok(Some(update)) => note_check(&feed, "available", Some(update.version.clone()), None),
        Ok(None) => note_check(&feed, "up_to_date", None, None),
        Err(e) => note_check(&feed, "failed", None, Some(e)),
    }
}

/// The last check (the automatic one every 6 hours, or the button's); null before the first.
#[tauri::command]
fn last_update_check() -> Option<serde_json::Value> {
    LAST_CHECK.lock().ok().and_then(|l| l.clone())
}

/// A project in the tray's Run locally ▸ and Playtest ▸ menus (`recentProjects` in desktop.svelte.ts).
#[derive(serde::Deserialize, Clone, PartialEq)]
struct Project {
    id: String,
    name: String,
}

/// What the tray shows now, so a refresh that changes nothing (every 2 seconds) rebuilds nothing.
static TRAY_SHOWN: Mutex<Option<(String, bool, Vec<Project>)>> = Mutex::new(None);

/// The tray's menu: the runner's Pause or Resume, and the projects here to run or playtest.
fn tray_menu(app: &AppHandle, paused: bool, recent: &[Project]) -> tauri::Result<Menu<Wry>> {
    let open = MenuItem::with_id(app, "open", "Open Yard", true, None::<&str>)?;
    let machine = MenuItem::with_id(app, "machine", "Open this machine", true, None::<&str>)?;
    let pause = if paused {
        MenuItem::with_id(app, "resume", "Resume runner", true, None::<&str>)?
    } else {
        MenuItem::with_id(app, "pause", "Pause runner", true, None::<&str>)?
    };
    let projects = |prefix: &str, id: &str, label: &str| -> tauri::Result<Submenu<Wry>> {
        let items = if recent.is_empty() {
            vec![MenuItem::with_id(app, format!("{prefix}:none"), "No projects on this machine yet", false, None::<&str>)?]
        } else {
            recent
                .iter()
                .map(|p| MenuItem::with_id(app, format!("{prefix}:{}", p.id), &p.name, true, None::<&str>))
                .collect::<tauri::Result<Vec<_>>>()?
        };
        let refs: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(|i| i as &dyn IsMenuItem<Wry>).collect();
        Submenu::with_id_and_items(app, id, label, true, &refs)
    };
    let run = projects("run", "run-menu", "Run locally")?;
    let play = projects("playtest", "playtest-menu", "Playtest")?;
    let updates = MenuItem::with_id(app, "updates", "Check for updates", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit (workspaces keep running)", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let sep3 = PredefinedMenuItem::separator(app)?;
    Menu::with_items(app, &[&open, &machine, &sep1, &pause, &run, &play, &sep2, &updates, &sep3, &quit])
}

/// An entry of the app menu bar as the window sends it (`MenuEntry` in packages/shared/src/commands.ts).
#[derive(serde::Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum MenuEntry {
    Item { id: String, title: String, accel: Option<String> },
    Native { item: String },
    Separator,
}

#[derive(serde::Deserialize)]
struct MenuGroup {
    name: String,
    entries: Vec<MenuEntry>,
}

/// App menu item ids carry this prefix, so the tray's own ids never mix with them.
const MENU_PREFIX: &str = "menu:";

fn menu_entry(app: &AppHandle, entry: &MenuEntry) -> tauri::Result<Box<dyn IsMenuItem<Wry>>> {
    Ok(match entry {
        MenuEntry::Separator => Box::new(PredefinedMenuItem::separator(app)?),
        MenuEntry::Item { id, title, accel } => Box::new(MenuItem::with_id(app, format!("{MENU_PREFIX}{id}"), title, true, accel.as_deref())?),
        MenuEntry::Native { item } => Box::new(match item.as_str() {
            "undo" => PredefinedMenuItem::undo(app, None)?,
            "redo" => PredefinedMenuItem::redo(app, None)?,
            "cut" => PredefinedMenuItem::cut(app, None)?,
            "copy" => PredefinedMenuItem::copy(app, None)?,
            "paste" => PredefinedMenuItem::paste(app, None)?,
            "selectAll" => PredefinedMenuItem::select_all(app, None)?,
            "minimize" => PredefinedMenuItem::minimize(app, None)?,
            "zoom" => PredefinedMenuItem::maximize(app, None)?,
            "fullscreen" => PredefinedMenuItem::fullscreen(app, None)?,
            "hide" => PredefinedMenuItem::hide(app, None)?,
            "hideOthers" => PredefinedMenuItem::hide_others(app, None)?,
            "about" => PredefinedMenuItem::about(app, Some("About Yard"), None)?,
            _ => PredefinedMenuItem::separator(app)?,
        }),
    })
}

/// The window's menu bar (`menuSetup` in desktop.svelte.ts), set once it starts.
#[tauri::command]
fn set_menu(app: AppHandle, groups: Vec<MenuGroup>) -> Result<(), String> {
    let build = || -> tauri::Result<Menu<Wry>> {
        let mut subs = Vec::new();
        for g in &groups {
            let items = g.entries.iter().map(|e| menu_entry(&app, e)).collect::<tauri::Result<Vec<_>>>()?;
            let refs: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(|i| i.as_ref()).collect();
            subs.push(Submenu::with_items(&app, &g.name, true, &refs)?);
        }
        let refs: Vec<&dyn IsMenuItem<Wry>> = subs.iter().map(|s| s as &dyn IsMenuItem<Wry>).collect();
        Menu::with_items(&app, &refs)
    };
    let menu = build().map_err(|e| e.to_string())?;
    app.set_menu(menu).map_err(|e| e.to_string())?;
    Ok(())
}

/// The window's own preferences that must outlive its address (the backend's port changes at every start).
#[derive(serde::Serialize, serde::Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Prefs {
    #[serde(default)]
    web_window: bool,
}

fn prefs_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("prefs.json"))
}

fn read_prefs(app: &AppHandle) -> Prefs {
    prefs_path(app).and_then(|p| fs::read_to_string(p).ok()).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

#[tauri::command]
fn get_prefs(app: AppHandle) -> Prefs {
    read_prefs(&app)
}

/// Settings → "Open Yard in a window". Off by default: the web app opens in the browser (O-Q2).
#[tauri::command]
fn set_web_window(app: AppHandle, on: bool) -> Result<(), String> {
    let path = prefs_path(&app).ok_or("no config folder")?;
    fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    let mut prefs = read_prefs(&app);
    prefs.web_window = on;
    fs::write(path, serde_json::to_string(&prefs).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// Opens the web app: in the browser, or in the "Yard" window when `window` is set. A `command` (a web registry id,
/// `palette.search`) goes to an open "Yard" window as a `yard-command` event; a new window only loads the address.
/// `machine` is this computer's runner: the window's pages read it as `window.__YARD_DESKTOP__`, for "Keep on this
/// Mac" and Reveal in Files.
#[tauri::command]
fn open_web(app: AppHandle, url: String, window: bool, command: Option<String>, machine: Option<String>) -> Result<(), String> {
    let parsed: tauri::Url = url.parse().map_err(|_| "not an address".to_string())?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("only web addresses open".into());
    }
    if !window {
        #[allow(deprecated)]
        return app.shell().open(parsed.as_str(), None).map_err(|e| e.to_string());
    }
    if let Some(w) = app.get_webview_window("web") {
        match command {
            Some(id) => {
                let id = serde_json::to_string(&id).map_err(|e| e.to_string())?;
                let _ = w.eval(format!("window.dispatchEvent(new CustomEvent('yard-command', {{ detail: {{ id: {id} }} }}))"));
            }
            None => w.navigate(parsed).map_err(|e| e.to_string())?,
        }
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    let desktop = serde_json::json!({ "machineId": machine, "os": std::env::consts::OS });
    WebviewWindowBuilder::new(&app, "web", WebviewUrl::External(parsed))
        .initialization_script(&format!("window.__YARD_DESKTOP__ = Object.freeze({desktop});"))
        .title("Yard")
        .inner_size(1280.0, 820.0)
        .min_inner_size(400.0, 560.0)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// The tray icon for a state: the app's icon (the Yard mark, D-54) with a dot in the corner, the sun's yellow while
/// agents work, tomato when Yard needs the person, grey while paused; faded while offline; the plain mark online.
fn state_icon(base: &Image<'_>, state: &str) -> Image<'static> {
    let (w, h) = (base.width(), base.height());
    let mut px = base.rgba().to_vec();
    if state == "offline" {
        for p in px.chunks_exact_mut(4) {
            let grey = ((p[0] as u32 * 30 + p[1] as u32 * 59 + p[2] as u32 * 11) / 100) as u8;
            p[0] = grey;
            p[1] = grey;
            p[2] = grey;
            p[3] = p[3] / 2;
        }
        return Image::new_owned(px, w, h);
    }
    let dot = match state {
        "working" => [0xF5, 0xC0, 0x4A],
        "needs-you" => [0xDD, 0x5A, 0x34],
        "paused" => [0x9A, 0x98, 0x92],
        _ => return Image::new_owned(px, w, h),
    };
    let r = w.min(h) as f32 * 0.22;
    let (cx, cy) = (w as f32 - r - 1.0, h as f32 - r - 1.0);
    for y in 0..h {
        for x in 0..w {
            let d = ((x as f32 + 0.5 - cx).powi(2) + (y as f32 + 0.5 - cy).powi(2)).sqrt();
            let i = ((y * w + x) * 4) as usize;
            if d <= r {
                px[i..i + 4].copy_from_slice(&[dot[0], dot[1], dot[2], 0xFF]);
            } else if d <= r + (w as f32 / 32.0).max(1.0) {
                // A ring of the menu bar's own colour around the dot, so it reads on the mark.
                px[i..i + 4].copy_from_slice(&[0xED, 0xEA, 0xE3, 0xFF]);
            }
        }
    }
    Image::new_owned(px, w, h)
}

/// A tray menu item the window carries out (`onTray` in desktop.svelte.ts), sent as a `yard-tray` event.
fn tell_window(app: &AppHandle, action: serde_json::Value) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval(format!("window.dispatchEvent(new CustomEvent('yard-tray', {{ detail: {action} }}))"));
    }
}

/// ⌘Q in the window: the app quits; workspaces keep running (the runner is a service of its own).
#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

/// What the window says the tray shows (`trayState` in apps/desktop/src/lib/desktop.svelte.ts), whether the runner is
/// paused, and the projects here, last run first.
#[tauri::command]
fn set_tray(app: AppHandle, state: String, paused: Option<bool>, recent: Option<Vec<Project>>) -> Result<(), String> {
    let paused = paused.unwrap_or(false);
    let recent = recent.unwrap_or_default();
    let shown = (state.clone(), paused, recent.clone());
    {
        let mut last = TRAY_SHOWN.lock().map_err(|e| e.to_string())?;
        if last.as_ref() == Some(&shown) {
            return Ok(());
        }
        let menu_changed = last.as_ref().map_or(true, |(_, p, r)| *p != paused || *r != recent);
        *last = Some(shown);
        if let Some(tray) = app.tray_by_id("yard") {
            if menu_changed {
                tray.set_menu(Some(tray_menu(&app, paused, &recent).map_err(|e| e.to_string())?)).map_err(|e| e.to_string())?;
            }
            if let Some(base) = app.default_window_icon() {
                tray.set_icon(Some(state_icon(base, &state))).map_err(|e| e.to_string())?;
            }
        }
    }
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
/// separately, signed builds only, while it is idle (apps/runner/src/desktop-update.ts).
async fn update_shell(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let feed = feed_in_use();
    let found = match shell_updater(app, &feed) {
        Ok(updater) => updater.check().await,
        Err(e) => {
            note_check(&feed, "failed", None, Some(e.clone()));
            return Err(e.into());
        }
    };
    let found = match found {
        Ok(found) => found,
        Err(e) => {
            note_check(&feed, "failed", None, Some(e.to_string()));
            return Err(e.into());
        }
    };
    note_check(&feed, if found.is_some() { "available" } else { "up_to_date" }, found.as_ref().map(|u| u.version.clone()), None);
    if let Some(update) = found {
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
        .invoke_handler(tauri::generate_handler![set_tray, set_auto_update, update_now, set_update_feed, check_updates, last_update_check, quit, set_menu, get_prefs, set_web_window, open_web])
        // The app menu bar: ⌘Q quits here; the window's pages come up first; the rest is the window's (`onMenu`).
        .on_menu_event(|app, event| {
            let Some(id) = event.id.as_ref().strip_prefix(MENU_PREFIX) else { return };
            if id == "yard.quit" {
                app.exit(0);
                return;
            }
            if id.starts_with("yard.") || id.starts_with("run.") {
                show(app);
            }
            tell_window(app, serde_json::json!({ "kind": "menu", "id": id }));
        })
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
                .title("Yard")
                .inner_size(1040.0, 760.0)
                .min_inner_size(400.0, 560.0)
                .visible(!hidden)
                .build()?;

            // Until the window first says what runs here: offline, nothing to run yet.
            let menu = tray_menu(app.handle(), false, &[])?;
            TrayIconBuilder::with_id("yard")
                .icon(state_icon(app.default_window_icon().unwrap(), "offline"))
                .tooltip("Yard")
                .menu(&menu)
                .on_menu_event(|app, event| {
                    let id = event.id.as_ref();
                    match id {
                        "open" => show(app),
                        "machine" => {
                            show(app);
                            tell_window(app, serde_json::json!({ "kind": "page", "page": "computer" }));
                        }
                        "pause" | "resume" => tell_window(app, serde_json::json!({ "kind": id })),
                        "updates" => {
                            show(app);
                            tell_window(app, serde_json::json!({ "kind": "page", "page": "settings" }));
                            let handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = update_shell(&handle).await;
                            });
                        }
                        "quit" => app.exit(0),
                        _ => {
                            if let Some((kind, workspace)) = id.split_once(':') {
                                if (kind == "run" || kind == "playtest") && workspace != "none" {
                                    show(app);
                                    tell_window(app, serde_json::json!({ "kind": kind, "workspace": workspace }));
                                }
                            }
                        }
                    }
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
        // Closing the window hides it; the tray brings it back. The "Yard" web window closes for real.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() != "main" {
                    return;
                }
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .build(tauri::generate_context!())
        .expect("Yard for desktop did not start")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                stop_backend(app);
            }
        });
}
