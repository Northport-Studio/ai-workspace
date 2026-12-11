// Yard for desktop's shell. Everything the window does is in TypeScript: the bundled `yard desktop` serves the window
// and its API on 127.0.0.1 (apps/runner/src/desktop/). This file only starts it, opens a window on its address, keeps
// a tray icon, starts with the computer, and installs updates of itself without asking, unless the person turned
// automatic updates off in the window (Help & logs).
//
// The window holds two webviews: "main", the local UI (the title bar, the rail, the runner screens), and "web", the Yard
// web app on the server's web origin, placed where the local UI says (`web_show`). web.rs decides what the web webview
// may load and call.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod web;

use std::{
    fs,
    sync::atomic::{AtomicBool, Ordering},
    sync::{mpsc, Mutex},
    time::Duration,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    webview::{NewWindowResponse, WebviewBuilder},
    window::WindowBuilder,
    AppHandle, LogicalPosition, LogicalSize, Manager, Rect, RunEvent, Url, WebviewUrl, WindowEvent,
};
use tauri_plugin_shell::{process::CommandChild, ShellExt};
use web::{ConnectCode, DesktopInfo, Navigation};

/// The `yard desktop` this app started (the window's backend), stopped when the app quits or installs an update: left
/// running, it keeps `yard.exe` in the install folder open and the installer cannot replace it.
struct Backend(Mutex<Option<CommandChild>>);

/// The web webview's origin (once the local UI opened it) and what `desktop_info` answers.
#[derive(Default)]
struct Web {
    origin: Mutex<Option<Url>>,
    info: Mutex<DesktopInfo>,
    /// A `connect_start` waiting for the local UI's `connect_code`.
    connect: Mutex<Option<mpsc::Sender<Result<ConnectCode, String>>>>,
}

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

/// The local UI shows the web app (the rail's "Yard") in the area it leaves for it, in CSS pixels. The first call
/// creates the web webview on `origin` (the server's web app); a call with another origin (the server was changed)
/// makes it again. The webview keeps its page while hidden, so switching back finds it as it was. `path` (first run:
/// `/setup`) opens that page of the origin; without it the page stays where the person left it.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn web_show(app: AppHandle, origin: String, api_origin: Option<String>, path: Option<String>, x: f64, y: f64, width: f64, height: f64) -> Result<(), String> {
    let origin = web::parse_origin(&origin)?;
    let page = path.as_deref().and_then(|p| web::page_url(&origin, p));
    let api = api_origin.as_deref().and_then(|a| Url::parse(a).ok());
    let state = app.state::<Web>();
    let bounds = Rect { position: LogicalPosition::new(x, y).into(), size: LogicalSize::new(width.max(1.0), height.max(1.0)).into() };
    let mut current = state.origin.lock().map_err(|e| e.to_string())?;
    if let Some(view) = app.get_webview(web::WEB) {
        if current.as_ref() == Some(&origin) {
            view.set_bounds(bounds).map_err(|e| e.to_string())?;
            if let Some(page) = page {
                view.navigate(page).map_err(|e| e.to_string())?;
            }
            return view.show().map_err(|e| e.to_string());
        }
        let _ = view.close();
    }
    let window = app.get_window("main").ok_or("The window is not open")?;
    // The bridge answers only pages of this origin: added before the first page loads.
    app.add_capability(web::bridge_capability(&origin)).map_err(|e| e.to_string())?;
    let (nav_web, nav_api, nav_app) = (origin.clone(), api.clone(), app.clone());
    let (new_app, new_web, new_api) = (app.clone(), origin.clone(), api);
    let builder = WebviewBuilder::new(web::WEB, WebviewUrl::External(page.unwrap_or_else(|| origin.clone())))
        .devtools(cfg!(debug_assertions))
        .on_navigation(move |to| match web::navigation(&nav_web, nav_api.as_ref(), to) {
            Navigation::Stay => true,
            Navigation::Browser => {
                open_in_browser(&nav_app, to);
                false
            }
            Navigation::Refuse => false,
        })
        // `target=_blank` and `window.open`: never a second window here. A page of the web origin opened that way
        // (an "Open in a new tab") opens in the system browser too, where the person is signed in or signs in.
        .on_new_window(move |to, _| {
            if web::navigation(&new_web, new_api.as_ref(), &to) != Navigation::Refuse {
                open_in_browser(&new_app, &to);
            }
            NewWindowResponse::Deny
        });
    window.add_child(builder, bounds.position, bounds.size).map_err(|e| e.to_string())?;
    *current = Some(origin);
    Ok(())
}

/// The rail's "This computer": the web app is hidden, not closed.
#[tauri::command]
fn web_hide(app: AppHandle) -> Result<(), String> {
    match app.get_webview(web::WEB) {
        Some(view) => view.hide().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

/// The local UI tells the shell what the web app may know (`desktop_info`), at every refresh of its state.
#[tauri::command]
fn set_desktop_info(app: AppHandle, info: DesktopInfo) -> Result<(), String> {
    let state = app.state::<Web>();
    *state.info.lock().map_err(|e| e.to_string())? = DesktopInfo { version: app.package_info().version.to_string(), ..info.checked() };
    Ok(())
}

/// Bridge: the web app asks whether it runs in Yard for desktop, and on which computer.
#[tauri::command]
fn desktop_info(app: AppHandle) -> Result<DesktopInfo, String> {
    let info = app.state::<Web>().info.lock().map_err(|e| e.to_string())?.clone();
    Ok(DesktopInfo { version: app.package_info().version.to_string(), ..info })
}

/// Bridge: the web app sends the person to a runner screen ("See this computer's logs").
#[tauri::command]
fn open_runner_screen(app: AppHandle, screen: String) -> Result<(), String> {
    let page = web::runner_screen(&screen).ok_or("Unknown screen")?;
    show_screen(&app, page);
    Ok(())
}

/// Bridge: the web app starts connecting this computer (the Computer step of Get started). The local UI runs
/// `yard connect` as it does for its own Connect button, but without opening the browser and with the confirm gate: the
/// page gets only the code, approves it with the person's session, and the computer is connected only once the person
/// says yes in the local UI ("Connect this computer to …?"), which no script of the web page can reach.
#[tauri::command]
async fn connect_start(app: AppHandle) -> Result<ConnectCode, String> {
    let (tx, rx) = mpsc::channel();
    {
        let state = app.state::<Web>();
        let mut waiting = state.connect.lock().map_err(|e| e.to_string())?;
        if waiting.is_some() {
            return Err("Already connecting this computer".into());
        }
        *waiting = Some(tx);
    }
    let main = app.get_webview("main").ok_or("The window is not open")?;
    let asked = main.eval("window.dispatchEvent(new CustomEvent('yard:connect-start'))");
    let answer = match asked {
        Ok(()) => tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(Duration::from_secs(60)))
            .await
            .map_err(|e| e.to_string())
            .and_then(|r| r.map_err(|_| "This computer did not answer in time".to_string())),
        Err(e) => Err(e.to_string()),
    };
    // Whatever happened, the next connect_start may try again.
    if let Ok(mut waiting) = app.state::<Web>().connect.lock() {
        waiting.take();
    }
    answer?
}

/// The local UI's answer to `connect_start`: the code `yard connect` got, or why there is none.
#[tauri::command]
fn connect_code(app: AppHandle, code: Option<ConnectCode>, error: Option<String>) -> Result<(), String> {
    let state = app.state::<Web>();
    let waiting = state.connect.lock().map_err(|e| e.to_string())?.take().ok_or("Nothing is waiting for a code")?;
    let answer = match code.and_then(ConnectCode::checked) {
        Some(code) => Ok(code),
        None => Err(error.map(|e| e.chars().take(300).collect()).unwrap_or_else(|| "This computer could not start connecting".into())),
    };
    let _ = waiting.send(answer);
    Ok(())
}

/// Tells the local UI which page to show: "yard" for the web app, else a runner page. The name is one of a fixed list,
/// never text from a page.
fn show_screen(app: &AppHandle, page: &'static str) {
    if page != "yard" {
        if let Some(view) = app.get_webview(web::WEB) {
            let _ = view.hide();
        }
    }
    if let Some(main) = app.get_webview("main") {
        let _ = main.eval(format!("window.dispatchEvent(new CustomEvent('yard:screen', {{ detail: '{page}' }}))"));
    }
}

#[allow(deprecated)]
fn open_in_browser(app: &AppHandle, url: &Url) {
    if url.scheme() == "http" || url.scheme() == "https" {
        let _ = app.shell().open(url.as_str(), None);
    }
}

fn show(app: &AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// The shell's own update: checked at start and every 6 hours, installed without asking while automatic updates are
/// on (or at "Update now"). The runner updates itself
/// separately, signed builds only, while it is idle (apps/runner/src/desktop-update.ts).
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
        .manage(Web::default())
        .invoke_handler(tauri::generate_handler![
            set_tray,
            set_auto_update,
            update_now,
            connect_start,
            connect_code,
            web_show,
            web_hide,
            set_desktop_info,
            desktop_info,
            open_runner_screen
        ])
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
            let window = WindowBuilder::new(app, "main")
                .title("Yard")
                .inner_size(1040.0, 760.0)
                .min_inner_size(400.0, 560.0)
                .visible(!hidden)
                .build()?;
            let size = window.inner_size()?.to_logical::<f64>(window.scale_factor()?);
            window.add_child(
                WebviewBuilder::new("main", WebviewUrl::External(address.parse()?)).auto_resize(),
                LogicalPosition::new(0.0, 0.0),
                size,
            )?;

            let open = MenuItem::with_id(app, "open", "Open Yard", true, None::<&str>)?;
            let computer = MenuItem::with_id(app, "computer", "This computer", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit (workspaces keep running)", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &computer, &quit])?;
            TrayIconBuilder::with_id("yard")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Yard")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => {
                        show(app);
                        show_screen(app, "yard");
                    }
                    "computer" => {
                        show(app);
                        show_screen(app, "computer");
                    }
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
        .expect("Yard for desktop did not start")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                stop_backend(app);
            }
        });
}
