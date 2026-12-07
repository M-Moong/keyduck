mod db;
mod input;
mod stats;
mod tracker;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chrono::Local;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use stats::{
    crossed_milestones, group_thousands, milestone_message, px_to_meters, summarize, top_keys,
    DaySummary, DashboardTotals, KeyCount, Pending, KEY_CODES,
};
use tauri::menu::{MenuBuilder, MenuEvent, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_notification::NotificationExt;

pub struct AppState {
    db: Arc<Mutex<Connection>>,
    pending: Arc<Pending>,
    tracker: Mutex<Option<tracker::Tracker>>,
    /// Counting should run: set at launch and by Start, cleared by Pause.
    wanted: AtomicBool,
}

pub struct TrayItems {
    keys: MenuItem<tauri::Wry>,
    clicks: MenuItem<tauri::Wry>,
    dist: MenuItem<tauri::Wry>,
    wheel: MenuItem<tauri::Wry>,
    toggle: MenuItem<tauri::Wry>,
}

#[derive(Serialize)]
pub struct Dashboard {
    running: bool,
    tracking_since: Option<String>,
    top_keys: Vec<KeyCount>,
    #[serde(flatten)]
    totals: DashboardTotals,
    hourly: [u64; 24],
}

#[derive(Clone, Serialize)]
struct Clicks {
    left: u64,
    right: u64,
    middle: u64,
}

#[derive(Clone, Serialize)]
struct CountsPayload {
    keys: u64,
    clicks: Clicks,
    distance_m: f64,
    wheel_turns: f64,
    tracking_since: Option<String>,
    top_keys: Vec<KeyCount>,
    hour: [u64; 24],
}

#[derive(Clone, Serialize)]
struct Milestone {
    keys: u64,
}

#[derive(Serialize, Deserialize)]
pub struct Settings {
    language: String,
    milestone_notifications: bool,
}

struct Today {
    summary: DaySummary,
    /// When counting first started today; None until a start is recorded.
    since: Option<String>,
    top_keys: Vec<KeyCount>,
}

fn today_summary(state: &AppState) -> Result<Today, String> {
    let (date, hour) = db::local_now();
    // Read under the db lock, the same lock flush takes to move pending counts into the db.
    let conn = state.db.lock().unwrap();
    let pending = state.pending.peek();
    let mut rows = db::day_rows(&conn, &date).map_err(|e| e.to_string())?;
    rows.push((hour, pending));
    let since = db::tracking_since(&conn, &date).map_err(|e| e.to_string())?;
    let mut pairs = db::day_keys(&conn, &date).map_err(|e| e.to_string())?;
    pairs.extend(KEY_CODES.iter().zip(pending.by_key.0).map(|(k, n)| (k.to_string(), n)));
    Ok(Today { summary: summarize(&rows), since, top_keys: top_keys(pairs) })
}

fn start_inner(state: &AppState) -> Result<(), String> {
    let mut tracker = state.tracker.lock().unwrap();
    if tracker.is_none() {
        *tracker = Some(tracker::start(state.db.clone(), state.pending.clone())?);
        let (date, _) = db::local_now();
        let res = db::record_start(&state.db.lock().unwrap(), &date, &db::local_iso(Local::now()));
        if let Err(e) = res {
            eprintln!("failed to record tracking start: {e}");
        }
    }
    Ok(())
}

fn stop_inner(state: &AppState) {
    let running = state.tracker.lock().unwrap().take();
    if let Some(t) = running {
        t.stop();
    }
}

/// Start/Pause from the user. The ticker restarts counting after a failed start while `wanted` is set.
fn user_start(state: &AppState) -> Result<(), String> {
    state.wanted.store(true, Ordering::SeqCst);
    start_inner(state)
}

fn user_stop(state: &AppState) {
    state.wanted.store(false, Ordering::SeqCst);
    stop_inner(state);
}

fn default_language() -> String {
    match sys_locale::get_locale() {
        Some(l) if l.starts_with("ko") => "ko".into(),
        _ => "en".into(),
    }
}

fn load_settings(conn: &Connection) -> Result<Settings, String> {
    let err = |e: rusqlite::Error| e.to_string();
    Ok(Settings {
        language: db::get_setting(conn, "language").map_err(err)?.unwrap_or_else(default_language),
        milestone_notifications: db::get_setting(conn, "milestone_notifications")
            .map_err(err)?
            .map_or(true, |v| v == "1"),
    })
}

fn show_main(app: &AppHandle, navigate: Option<&str>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    if let Some(page) = navigate {
        let _ = app.emit("navigate", page);
    }
}

fn on_menu(app: &AppHandle, event: MenuEvent) {
    let state = app.state::<AppState>();
    match event.id().as_ref() {
        "toggle" => {
            let running = state.tracker.lock().unwrap().is_some();
            if running {
                user_stop(&state);
            } else if user_start(&state).is_err() {
                // Show the window so the user sees the permission message.
                show_main(app, None);
            }
        }
        "dashboard" => show_main(app, None),
        "settings" => show_main(app, Some("settings")),
        "quit" => app.exit(0),
        _ => {}
    }
}

/// Every 250ms: emit counts, fire milestones, poll permission (1s), refresh tray labels (2s).
fn spawn_ticker(app: AppHandle) {
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        let mut last_keys = today_summary(&state).map(|t| t.summary.total.keys).unwrap_or(0);
        let mut last_date = db::local_now().0;
        let mut last_granted: Option<bool> = None;
        let mut tick: u32 = 0;
        loop {
            std::thread::sleep(Duration::from_millis(250));

            let running = state.tracker.lock().unwrap().is_some();
            if tick % 4 == 0 {
                let granted = input::permission_granted();
                if last_granted != Some(granted) {
                    last_granted = Some(granted);
                    let _ = app.emit("permission-changed", if granted { "granted" } else { "denied" });
                }
                if granted && state.wanted.load(Ordering::SeqCst) && !running {
                    // Retries every second until it starts; a failure is reported, not dropped.
                    if let Err(e) = start_inner(&state) {
                        let _ = app.emit("tracking-error", e);
                    }
                }
            }

            let (date, _) = db::local_now();
            if date != last_date {
                // Counting that runs across midnight starts the new day at 00:00.
                if running {
                    let res = db::record_start(&state.db.lock().unwrap(), &date, &db::midnight_iso(&date));
                    if let Err(e) = res {
                        eprintln!("failed to record day start: {e}");
                    }
                }
                last_date = date;
            }
            if let Ok(Today { summary: s, since: tracking_since, top_keys }) = today_summary(&state) {
                let keys = s.total.keys;
                let milestones: Vec<u64> = crossed_milestones(last_keys, keys).collect();
                if !milestones.is_empty() {
                    let settings = load_settings(&state.db.lock().unwrap());
                    for m in milestones {
                        let _ = app.emit("milestone", Milestone { keys: m });
                        if let Ok(st) = &settings {
                            if st.milestone_notifications {
                                let _ = app
                                    .notification()
                                    .builder()
                                    .title("Desktrace")
                                    .body(milestone_message(&st.language, m))
                                    .show();
                            }
                        }
                    }
                }
                last_keys = keys;

                if running {
                    let _ = app.emit(
                        "counts-updated",
                        CountsPayload {
                            keys,
                            clicks: Clicks { left: s.total.left, right: s.total.right, middle: s.total.middle },
                            distance_m: px_to_meters(s.total.move_px),
                            wheel_turns: s.total.wheel_turns,
                            tracking_since,
                            top_keys,
                            hour: s.hourly,
                        },
                    );
                }

                if tick % 8 == 0 {
                    if let Some(items) = app.try_state::<TrayItems>() {
                        let _ = items.keys.set_text(format!("Keys: {}", group_thousands(keys)));
                        let clicks = s.total.left + s.total.right + s.total.middle;
                        let _ = items.clicks.set_text(format!("Clicks: {}", group_thousands(clicks)));
                        let _ = items.dist.set_text(format!("Mouse: {:.1} m", px_to_meters(s.total.move_px)));
                        let _ = items.wheel.set_text(format!("Wheel: {:.1} turns", s.total.wheel_turns));
                        let _ = items.toggle.set_text(if running { "Stop" } else { "Start" });
                    }
                }
            }
            tick = tick.wrapping_add(1);
        }
    });
}

#[tauri::command]
async fn start_tracking(state: State<'_, AppState>) -> Result<(), String> {
    user_start(&state)
}

#[tauri::command]
async fn stop_tracking(state: State<'_, AppState>) -> Result<(), String> {
    user_stop(&state);
    Ok(())
}

#[tauri::command]
async fn get_dashboard(state: State<'_, AppState>) -> Result<Dashboard, String> {
    let Today { summary, since, top_keys } = today_summary(&state)?;
    Ok(Dashboard {
        running: state.tracker.lock().unwrap().is_some(),
        tracking_since: since,
        top_keys,
        totals: (&summary.total).into(),
        hourly: summary.hourly,
    })
}

#[tauri::command]
fn permission_status() -> &'static str {
    if input::permission_granted() {
        "granted"
    } else {
        "denied"
    }
}


#[tauri::command]
fn restart_app(app: AppHandle) {
    app.restart()
}

#[tauri::command]
fn open_permission_settings() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    std::process::Command::new("open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent")
        .status()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn get_settings(state: State<'_, AppState>) -> Result<Settings, String> {
    load_settings(&state.db.lock().unwrap())
}

#[tauri::command]
async fn set_settings(state: State<'_, AppState>, settings: Settings) -> Result<(), String> {
    if settings.language != "ko" && settings.language != "en" {
        return Err(format!("unsupported language: {}", settings.language));
    }
    let conn = state.db.lock().unwrap();
    db::set_setting(&conn, "language", &settings.language).map_err(|e| e.to_string())?;
    let milestone = if settings.milestone_notifications { "1" } else { "0" };
    db::set_setting(&conn, "milestone_notifications", milestone).map_err(|e| e.to_string())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .on_window_event(|window, event| {
            // Close hides to the tray instead of quitting.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = db::open(dir.join("desktrace.sqlite"))?;
            app.manage(AppState {
                db: Arc::new(Mutex::new(conn)),
                pending: Arc::new(Pending::default()),
                tracker: Mutex::new(None),
                wanted: AtomicBool::new(true),
            });

            let keys = MenuItem::with_id(app, "keys", "Keys: 0", false, None::<&str>)?;
            let clicks = MenuItem::with_id(app, "clicks", "Clicks: 0", false, None::<&str>)?;
            let dist = MenuItem::with_id(app, "dist", "Mouse: 0.0 m", false, None::<&str>)?;
            let wheel = MenuItem::with_id(app, "wheel", "Wheel: 0.0 turns", false, None::<&str>)?;
            let toggle = MenuItem::with_id(app, "toggle", "Start", true, None::<&str>)?;
            let menu = MenuBuilder::new(app)
                .item(&keys)
                .item(&clicks)
                .item(&dist)
                .item(&wheel)
                .separator()
                .item(&toggle)
                .text("dashboard", "Open Dashboard")
                .text("settings", "Settings")
                .separator()
                .text("quit", "Quit")
                .build()?;
            TrayIconBuilder::with_id("tray")
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .on_menu_event(on_menu)
                .build(app)?;
            app.manage(TrayItems { keys, clicks, dist, wheel, toggle });

            if !input::permission_granted() {
                input::request_permission();
            }
            spawn_ticker(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            start_tracking,
            stop_tracking,
            get_dashboard,
            permission_status,
            open_permission_settings,
            restart_app,
            get_settings,
            set_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running Desktrace");
}
