mod autostart;
mod cutout;
mod db;
mod drawer;
mod input;
mod native;
mod overlay;
mod panel;
mod picture;
mod placement;
mod rage;
mod stats;
mod toast;
mod tracker;
mod tray_pose;
mod update;

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chrono::Local;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use stats::{
    crossed_milestones, group_thousands, hour_keys, px_to_meters, summarize, top_keys, DashboardTotals, DaySummary,
    Delta, HourKeys, KeyCount, Pending, KEY_CODES,
};
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, MenuBuilder, MenuEvent, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, Theme};
use tray_pose::Pose;

pub struct AppState {
    app: AppHandle,
    db: Arc<Mutex<Connection>>,
    pending: Arc<Pending>,
    tracker: Mutex<Option<tracker::Tracker>>,
    /// Counting should run: set at launch and by Start, cleared by Pause.
    wanted: AtomicBool,
    rage: Mutex<rage::Rage>,
    /// The character cannot get up until it is revived: keys are counted as ever, but fill no gauge.
    fallen: AtomicBool,
    /// What the rage gauge measures time from.
    launched: Instant,
    /// Keys ever counted before this launch: with `pending.typed()` the total, without reading the database again.
    keys_before: u64,
    /// The toast page is listening, so what it is sent is not lost.
    toast_ready: AtomicBool,
    /// Language and milestone switch, kept so the ticker never reads the database for them. Refreshed by `apply_settings`.
    ticker_settings: Mutex<(String, bool)>,
}

pub struct TrayItems {
    keys: MenuItem<tauri::Wry>,
    clicks: MenuItem<tauri::Wry>,
    dist: MenuItem<tauri::Wry>,
    wheel: MenuItem<tauri::Wry>,
    toggle: CheckMenuItem<tauri::Wry>,
    overlay: CheckMenuItem<tauri::Wry>,
    dashboard: MenuItem<tauri::Wry>,
    settings: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

/// The tray menu texts, top to bottom. The wording follows src/i18n.ts.
fn menu_labels(language: &str, total: &Delta, running: bool) -> [String; 9] {
    let keys = group_thousands(total.keys);
    let clicks = group_thousands(total.left + total.right + total.middle);
    let meters = px_to_meters(total.move_px);
    let turns = total.wheel_turns;
    if language == "ko" {
        [
            format!("키 입력: {keys}"),
            format!("클릭: {clicks}"),
            format!("마우스 이동: {meters:.1} m"),
            format!("휠: {turns:.1}바퀴"),
            if running { "지켜보는 중 👀" } else { "딴짓 중" }.into(),
            "화면에 캐릭터 띄우기".into(),
            "대시보드 열기".into(),
            "설정".into(),
            "종료".into(),
        ]
    } else {
        [
            format!("Keys: {keys}"),
            format!("Clicks: {clicks}"),
            format!("Mouse: {meters:.1} m"),
            format!("Wheel: {turns:.1} turns"),
            if running { "Watching 👀" } else { "Slacking off" }.into(),
            "Character on screen".into(),
            "Open dashboard".into(),
            "Settings".into(),
            "Quit".into(),
        ]
    }
}

fn show_menu(app: &AppHandle, language: &str, total: &Delta, running: bool) {
    let Some(m) = app.try_state::<TrayItems>() else { return };
    let [keys, clicks, dist, wheel, toggle, over, dashboard, settings, quit] = menu_labels(language, total, running);
    let items = [
        (&m.keys, keys),
        (&m.clicks, clicks),
        (&m.dist, dist),
        (&m.wheel, wheel),
        (&m.dashboard, dashboard),
        (&m.settings, settings),
        (&m.quit, quit),
    ];
    for (item, text) in items {
        let _ = item.set_text(text);
    }
    let _ = m.toggle.set_text(toggle);
    let _ = m.toggle.set_checked(running);
    let _ = m.overlay.set_text(over);
    let shown = app.try_state::<overlay::Overlay>().is_some_and(|o| o.enabled());
    let _ = m.overlay.set_checked(shown);
}

/// Reads today's counts and writes the whole menu: at launch and when the language changes.
fn refresh_menu(app: &AppHandle, language: &str) {
    let state = app.state::<AppState>();
    let total = today_summary(&state).map(|t| t.summary.total).unwrap_or_default();
    let running = state.tracker.lock().unwrap().is_some();
    show_menu(app, language, &total, running);
}

impl AppState {
    fn total_keys(&self) -> u64 {
        self.keys_before + self.pending.typed()
    }
}

#[derive(Serialize)]
pub struct Dashboard {
    running: bool,
    total_keys: u64,
    tracking_since: Option<String>,
    top_keys: Vec<KeyCount>,
    #[serde(flatten)]
    totals: DashboardTotals,
    hourly: [u64; 24],
    hour_keys: Vec<HourKeys>,
}

#[derive(Clone, PartialEq, Serialize)]
struct Clicks {
    left: u64,
    right: u64,
    middle: u64,
}

#[derive(Clone, PartialEq, Serialize)]
struct CountsPayload {
    keys: u64,
    /// Keys ever counted, for the hats.
    total_keys: u64,
    clicks: Clicks,
    distance_m: f64,
    wheel_turns: f64,
    tracking_since: Option<String>,
    top_keys: Vec<KeyCount>,
    hour: [u64; 24],
    hour_keys: Vec<HourKeys>,
}

/// What one window has of the counts. Only a window on screen is sent them.
#[derive(Default)]
struct Feed {
    sent: Option<(u32, CountsPayload)>,
    away: bool,
}

impl Feed {
    /// Whether `next` goes to the window now. `Some(true)`: it was off screen, so what was counted meanwhile is
    /// for its numbers only, not to be acted out.
    fn take(&mut self, on_screen: bool, running: bool, new_day: bool, next: &(u32, CountsPayload)) -> Option<bool> {
        if !on_screen {
            self.away = true;
            return None;
        }
        let back = std::mem::take(&mut self.away);
        if !back && !new_day {
            if !running {
                // The first read after a resume is always sent: it clears a start error in the window.
                self.sent = None;
                return None;
            }
            if self.sent.as_ref() == Some(next) {
                return None;
            }
        }
        self.sent = running.then(|| next.clone());
        Some(back)
    }
}

#[derive(Clone, Serialize)]
struct CountsEvent<'a> {
    #[serde(flatten)]
    counts: &'a CountsPayload,
    catch_up: bool,
}

#[derive(Clone, Serialize)]
struct Milestone {
    keys: u64,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Settings {
    language: String,
    milestone_notifications: bool,
    character: String,
    /// "default" (stage left, sheet right) or "hud" (stage fills the window, numbers as cards).
    layout: String,
    /// The user's own face picture, if one is saved.
    picture: Option<picture::Placed>,
    /// The hat every character wears (`HATS`), or empty for none.
    hat: String,
    /// The title on the name tag, named after the hat it opens with (`stats::UNLOCKS`), or empty for none.
    title: String,
    /// The sprout was being worn before hats had to be earned, so it stays open. Only read: `lock_hats` writes it.
    sprout_kept: bool,
    /// The character over the desktop: on or off, and its size in percent (`overlay::PERCENTS`).
    overlay: bool,
    overlay_size: u32,
    /// Whether the character over the desktop shows its speech bubble.
    overlay_bubble: bool,
    /// Whether the treatment buttons (for marks and for swollen hands) show.
    show_cure: bool,
    /// Screen mode: "system" (follow the computer), "light" or "dark".
    theme: String,
}

struct Today {
    summary: DaySummary,
    /// When counting first started today; None until a start is recorded.
    since: Option<String>,
    top_keys: Vec<KeyCount>,
    hour_keys: Vec<HourKeys>,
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
    let pending_keys = KEY_CODES.iter().zip(pending.by_key.0).map(|(k, n)| (k.to_string(), n));
    pairs.extend(pending_keys.clone());
    let mut hour_pairs = db::day_hour_keys(&conn, &date).map_err(|e| e.to_string())?;
    hour_pairs.extend(pending_keys.map(|(k, n)| (hour, k, n)));
    let unranked = db::day_unranked(&conn, &date).map_err(|e| e.to_string())?;
    let language = db::get_setting(&conn, "language").map_err(|e| e.to_string())?;
    let english = language.unwrap_or_else(default_language) == "en";
    let hour_keys = hour_keys(&rows, &hour_pairs, &unranked, english);
    Ok(Today {
        summary: summarize(&rows),
        since,
        top_keys: top_keys(pairs, english),
        hour_keys,
    })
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
        let _ = state.app.emit("tracking-changed", true);
    }
    Ok(())
}

fn stop_inner(state: &AppState) {
    let running = state.tracker.lock().unwrap().take();
    if let Some(t) = running {
        t.stop();
        let _ = state.app.emit("tracking-changed", false);
    }
}

/// Emits each milestone crossed from `before` to `now`, and shows its toast when `enabled`. A failed toast is logged, never fatal.
fn report_milestones(
    before: u64,
    now: u64,
    enabled: bool,
    mut emit: impl FnMut(u64),
    mut toast: impl FnMut(u64) -> Result<(), String>,
) {
    for m in crossed_milestones(before, now) {
        emit(m);
        if enabled {
            if let Err(e) = toast(m) {
                eprintln!("milestone toast failed: {e}");
            }
        }
    }
}

/// Start/Pause from the user. The ticker restarts counting after a failed start while `wanted` is set.
fn user_start(state: &AppState) -> Result<(), String> {
    state.wanted.store(true, Ordering::SeqCst);
    let started = start_inner(state);
    sync_menu(state); // also after a failure: a click flips the check mark by itself
    started
}

fn user_stop(state: &AppState) {
    state.wanted.store(false, Ordering::SeqCst);
    stop_inner(state);
    sync_menu(state);
}

fn sync_menu(state: &AppState) {
    let settings = load_settings(&state.db.lock().unwrap());
    if let Ok(settings) = settings {
        refresh_menu(&state.app, &settings.language);
    }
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
        language: db::get_setting(conn, "language")
            .map_err(err)?
            .unwrap_or_else(default_language),
        milestone_notifications: db::get_setting(conn, "milestone_notifications")
            .map_err(err)?
            .is_none_or(|v| v == "1"),
        character: db::get_setting(conn, "character")
            .map_err(err)?
            .unwrap_or_else(|| "duck".into()),
        layout: db::get_setting(conn, "layout")
            .map_err(err)?
            .unwrap_or_else(|| "default".into()),
        picture: picture::load(conn).map_err(err)?,
        hat: db::get_setting(conn, "hat").map_err(err)?.unwrap_or_default(),
        title: db::get_setting(conn, "title").map_err(err)?.unwrap_or_default(),
        sprout_kept: db::get_setting(conn, "sprout_kept")
            .map_err(err)?
            .is_some_and(|v| v == "1"),
        // On until turned off.
        overlay: db::get_setting(conn, "overlay").map_err(err)?.is_none_or(|v| v == "1"),
        overlay_size: overlay::percent_saved(
            db::get_setting(conn, "overlay_percent").map_err(err)?,
            db::get_setting(conn, "overlay_size").map_err(err)?,
        ),
        overlay_bubble: db::get_setting(conn, "overlay_bubble")
            .map_err(err)?
            .is_none_or(|v| v == "1"),
        show_cure: db::get_setting(conn, "show_cure")
            .map_err(err)?
            .is_none_or(|v| v == "1"),
        theme: db::get_setting(conn, "theme")
            .map_err(err)?
            .unwrap_or_else(|| "system".into()),
    })
}

/// The hats one can choose (the pages draw them, character/look.ts).
const HATS: [&str; 9] = [
    "sprout",
    "egg",
    "tangerine",
    "beanie",
    "hardhat",
    "straw",
    "rubberduck",
    "crown",
    "bow",
];

/// Before there were hats a keycap picture carried its own extra: the one being worn becomes the hat. Done while no
/// hat has ever been saved, so running it again changes nothing.
fn migrate_hat(conn: &Connection) -> Result<(), String> {
    let err = |e: rusqlite::Error| e.to_string();
    if db::get_setting(conn, "hat").map_err(err)?.is_none() {
        let worn = picture::worn_extra(conn).map_err(err)?;
        db::set_setting(conn, "hat", &worn).map_err(err)?;
    }
    Ok(())
}

/// Once, when hats first have to be earned: a sprout already worn stays open, any other hat not yet earned comes off.
fn lock_hats(conn: &Connection) -> Result<(), String> {
    let err = |e: rusqlite::Error| e.to_string();
    if db::get_setting(conn, "sprout_kept").map_err(err)?.is_some() {
        return Ok(());
    }
    let worn = db::get_setting(conn, "hat").map_err(err)?.unwrap_or_default();
    let total = db::total_keys(conn).map_err(err)?;
    let locked = stats::UNLOCKS.iter().any(|(hat, need)| *hat == worn && total < *need);
    if locked && worn != "sprout" {
        db::set_setting(conn, "hat", "").map_err(err)?;
    }
    let kept = if worn == "sprout" { "1" } else { "0" };
    db::set_setting(conn, "sprout_kept", kept).map_err(err)
}

/// The hats that have opened since the last time this was asked, also across restarts.
fn announce_hats(conn: &Connection, announced: &mut u64, total: u64) -> Vec<&'static str> {
    let hats = stats::opened(*announced, total);
    if !hats.is_empty() {
        *announced = total;
        if let Err(e) = db::set_setting(conn, "hats_announced", &total.to_string()) {
            eprintln!("failed to record the hats announced: {e}");
        }
    }
    hats
}

fn hats_announced(conn: &Connection) -> u64 {
    let saved = db::get_setting(conn, "hats_announced").ok().flatten();
    saved.and_then(|v| v.parse().ok()).unwrap_or(0)
}

/// The theme forced on every window (title bar and page alike); None follows the system, also when it changes.
fn forced_theme(theme: &str) -> Option<Theme> {
    match theme {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        _ => None,
    }
}

fn show_main(app: &AppHandle, navigate: Option<&str>) {
    panel::hide(app);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    if let Some(page) = navigate {
        let _ = app.emit("navigate", page);
    }
}

/// A change from the tray or the character's own menu: saved, and told to the windows.
fn change_overlay(app: &AppHandle, change: impl FnOnce(&mut Settings)) -> Result<(), String> {
    let state = app.state::<AppState>();
    let mut settings = load_settings(&state.db.lock().unwrap())?;
    change(&mut settings);
    save_overlay(&state.db.lock().unwrap(), &settings)?;
    apply_settings(app, &settings);
    Ok(())
}

fn save_overlay(conn: &Connection, settings: &Settings) -> Result<(), String> {
    let on = if settings.overlay { "1" } else { "0" };
    db::set_setting(conn, "overlay", on).map_err(|e| e.to_string())?;
    db::set_setting(conn, "overlay_percent", &settings.overlay_size.to_string()).map_err(|e| e.to_string())?;
    let bubble = if settings.overlay_bubble { "1" } else { "0" };
    db::set_setting(conn, "overlay_bubble", bubble).map_err(|e| e.to_string())?;
    let cure = if settings.show_cure { "1" } else { "0" };
    db::set_setting(conn, "show_cure", cure).map_err(|e| e.to_string())
}

fn apply_settings(app: &AppHandle, settings: &Settings) {
    *app.state::<AppState>().ticker_settings.lock().unwrap() =
        (settings.language.clone(), settings.milestone_notifications);
    app.state::<overlay::Overlay>()
        .set(settings.overlay, settings.overlay_size);
    app.set_theme(forced_theme(&settings.theme));
    show_name(app, &settings.language);
    refresh_menu(app, &settings.language);
    let _ = app.emit("settings-changed", settings);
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
        "dashboard" => show_main(app, Some("dashboard")),
        "settings" => show_main(app, Some("settings")),
        "overlay-settings" => show_main(app, Some("overlay-settings")),
        "quit" => app.exit(0),
        "overlay" => {
            if let Err(e) = change_overlay(app, |s| s.overlay = !s.overlay) {
                eprintln!("failed to change the character on screen: {e}");
            }
        }
        _ => {}
    }
}

/// Name people see, in the app language. The bundle itself is always "Keyduck".
fn app_name(language: &str) -> &'static str {
    if language == "ko" {
        "키덕"
    } else {
        "Keyduck"
    }
}

fn show_name(app: &AppHandle, language: &str) {
    let name = app_name(language);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_title(name);
    }
    if let Some(tray) = app.tray_by_id("tray") {
        let _ = tray.set_tooltip(Some(name));
    }
}

/// On a screen too low or narrow for the configured size, the whole window goes inside the work area.
fn fit_main_window(app: &AppHandle) {
    let Some(w) = app.get_webview_window("main") else {
        return;
    };
    let (Ok(Some(monitor)), Ok(outer), Ok(inner)) = (w.current_monitor(), w.outer_size(), w.inner_size()) else {
        return;
    };
    let work = monitor.work_area();
    let work = placement::Area {
        x: work.position.x,
        y: work.position.y,
        w: work.size.width as i32,
        h: work.size.height as i32,
    };
    let frame = (
        outer.width as i32 - inner.width as i32,
        outer.height as i32 - inner.height as i32,
    );
    let Some(fit) = placement::fit_window(work, (inner.width as i32, inner.height as i32), frame) else {
        return;
    };
    let size = tauri::PhysicalSize::new(fit.w as u32, fit.h as u32);
    let scale = monitor.scale_factor();
    let least = |configured: f64, now: u32| ((configured * scale).round() as u32).min(now);
    let _ = w.set_min_size(Some(tauri::PhysicalSize::new(
        least(800.0, size.width),
        least(700.0, size.height),
    )));
    let _ = w.set_size(size);
    let _ = w.set_position(tauri::PhysicalPosition::new(fit.x, fit.y));
}

fn rage_step(state: &AppState, typed: u64, running: bool) -> rage::View {
    let now = state.launched.elapsed();
    let mut gauge = state.rage.lock().unwrap();
    if gauge.step(now, typed, running && !state.fallen.load(Ordering::Relaxed)) {
        if let Err(e) = record_blow(&state.db.lock().unwrap(), &mut gauge, now) {
            eprintln!("failed to record the blow-up: {e}");
        }
    }
    gauge.view(now)
}

fn record_blow(conn: &Connection, gauge: &mut rage::Rage, now: Duration) -> rusqlite::Result<()> {
    let Some(rest) = gauge.view(now).rest else {
        return Ok(());
    };
    let date = db::local_now().0;
    db::add_blow(conn, &date, if rest.boom { "boom" } else { "tired" })?;
    Ok(())
}

/// Moves the menu bar keyboard. Reads only the in-memory key counter, never the database.
fn spawn_tray(app: AppHandle) {
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        let start = state.launched;
        let mut told: Option<(u8, Option<rage::Rest>, Option<rage::Fate>)> = None;
        let mut keyboard = tray_pose::Keyboard::default();
        let mut shown: Option<(Pose, u8)> = None;
        let mut reduce_motion = tray_pose::reduce_motion();
        let mut checked = start;
        loop {
            if checked.elapsed() >= Duration::from_secs(2) {
                reduce_motion = tray_pose::reduce_motion();
                checked = Instant::now();
            }
            let running = state.tracker.lock().unwrap().is_some();
            let typed = state.pending.typed();
            // The gauge moves here, so that it also does while every window is hidden.
            let view = rage_step(&state, typed, running);
            if told != Some((view.heat, view.rest, view.next)) {
                told = Some((view.heat, view.rest, view.next));
                let _ = app.emit("rage", view);
            }
            let (pose, wait) = keyboard.step(start.elapsed(), typed, running, reduce_motion, &view);
            let heat = if running { tray_pose::level(view.heat) } else { 0 };
            if shown != Some((pose, heat)) {
                if let (Some(tray), Ok(icon)) = (app.tray_by_id("tray"), Image::from_bytes(tray_pose::frame(pose))) {
                    let mut rgba = icon.rgba().to_vec();
                    tray_pose::lift(&mut rgba, icon.width() as usize, tray_pose::lift_of(pose));
                    let icon = Image::new_owned(rgba, icon.width(), icon.height());
                    // Red cannot be a template image: those are drawn in the menu bar's own colour.
                    let _ = if heat == 0 {
                        tray.set_icon_templated(Some(icon))
                    } else {
                        let mut rgba = icon.rgba().to_vec();
                        tray_pose::redden(&mut rgba, heat);
                        tray.set_icon(Some(Image::new_owned(rgba, icon.width(), icon.height())))
                    };
                }
                shown = Some((pose, heat));
            }
            std::thread::sleep(wait);
        }
    });
}

/// The ticker's beat. Everything periodic counts beats, so it keeps real time whatever the send rate.
const BEAT: Duration = Duration::from_millis(250);
/// The beat while no window shows counts: nothing is waiting on it, so it wakes the app less.
const IDLE_BEAT: Duration = Duration::from_secs(1);

/// Beats between two runs of a periodic job: about 1s / 2s apart while a window is visible, 3s / 5s when not.
fn every(visible: bool, seen: u32, idle: u32) -> u32 {
    if visible {
        seen
    } else {
        idle
    }
}
/// How often counts are read while a window that shows them is open.
const VISIBLE_EVERY: Duration = Duration::from_millis(100);

/// The character over the desktop dozes after this long without input; until then it reacts as fast as a window.
const OVERLAY_AWAKE: Duration = Duration::from_secs(120);

fn on_screen(app: &AppHandle, label: &str) -> bool {
    app.get_webview_window(label)
        .is_some_and(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false))
}

/// Once when the date changes: the counts then go out even while counting is stopped, so that a window left
/// switched off over midnight does not keep yesterday's numbers.
fn date_changed(seen: &mut String, date: &str) -> bool {
    let new_day = seen != date;
    if new_day {
        *seen = date.into();
    }
    new_day
}

/// Sends changed counts and fires milestones every 100ms while a window is visible, every beat otherwise.
/// On beats: poll permissions (1s), refresh tray labels (2s).
fn spawn_ticker(app: AppHandle) {
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        let mut last_keys = today_summary(&state).map(|t| t.summary.total.keys).unwrap_or(0);
        let mut last_granted: Option<bool> = None;
        let mut tick: u32 = 0;
        let mut next_beat = Instant::now() + BEAT;
        let mut visible = false;
        let mut seen_date = db::local_now().0;
        let windows = ["main", panel::LABEL, overlay::LABEL];
        let mut shown = [false; 3];
        let mut feeds: [Feed; 3] = Default::default();
        let mut typed = (state.pending.typed(), Instant::now());
        let mut announced = hats_announced(&state.db.lock().unwrap());
        loop {
            let until_beat = next_beat.saturating_duration_since(Instant::now());
            std::thread::sleep(if visible {
                until_beat.min(VISIBLE_EVERY)
            } else {
                until_beat
            });
            let beat = Instant::now() >= next_beat;
            if beat {
                next_beat = (next_beat + if visible { BEAT } else { IDLE_BEAT }).max(Instant::now());
                let keys = state.pending.typed();
                if keys != typed.0 {
                    typed = (keys, Instant::now());
                }
                shown = windows.map(|label| on_screen(&app, label));
                visible = shown[0] || shown[1] || (shown[2] && typed.1.elapsed() < OVERLAY_AWAKE);
            }

            let running = state.tracker.lock().unwrap().is_some();
            if beat && tick.is_multiple_of(every(visible, 4, 3)) {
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

            let (date, hour) = db::local_now();
            if let Ok(Today {
                summary: s,
                since: tracking_since,
                top_keys,
                hour_keys,
            }) = today_summary(&state)
            {
                let keys = s.total.keys;
                // Left on overnight, the new day starts with its first key, not at 00:00.
                if running && tracking_since.is_none() && keys > 0 {
                    let res = db::record_start(&state.db.lock().unwrap(), &date, &db::local_iso(Local::now()));
                    if let Err(e) = res {
                        eprintln!("failed to record day start: {e}");
                    }
                }
                let enabled = state.ticker_settings.lock().unwrap().1;
                let mut milestone = 0;
                if keys > last_keys {
                    report_milestones(
                        last_keys,
                        keys,
                        enabled,
                        |m| {
                            let _ = app.emit("milestone", Milestone { keys: m });
                        },
                        |m| {
                            milestone = m;
                            Ok(())
                        },
                    );
                }
                last_keys = keys;
                // Recorded as told even while the toast is switched off, so that switching it on tells of nothing old.
                let total_keys = state.total_keys();
                let hats = if state.toast_ready.load(Ordering::Relaxed) {
                    announce_hats(&state.db.lock().unwrap(), &mut announced, total_keys)
                } else {
                    Vec::new()
                };
                if enabled && (milestone > 0 || !hats.is_empty()) {
                    if let Err(e) = toast::show(&app, milestone, hats, false) {
                        eprintln!("milestone toast failed: {e}");
                    }
                }

                let new_day = date_changed(&mut seen_date, &date);
                let payload = CountsPayload {
                    keys,
                    total_keys,
                    clicks: Clicks {
                        left: s.total.left,
                        right: s.total.right,
                        middle: s.total.middle,
                    },
                    distance_m: px_to_meters(s.total.move_px),
                    wheel_turns: s.total.wheel_turns,
                    tracking_since,
                    top_keys,
                    hour: s.hourly,
                    hour_keys,
                };
                // The hour is compared too, so the chart's current-hour mark moves without input.
                let next = (hour, payload);
                for ((label, on), feed) in windows.into_iter().zip(shown).zip(&mut feeds) {
                    if let Some(catch_up) = feed.take(on, running, new_day, &next) {
                        let event = CountsEvent {
                            counts: &next.1,
                            catch_up,
                        };
                        let _ = app.emit_to(label, "counts-updated", event);
                    }
                }

                // Taken on every pass, so an old key never shows up later. It has its own event name, which only
                // the dashboard listens for, and goes nowhere else.
                if let Some(key) = state.pending.take_last() {
                    if running && on_screen(&app, "main") && !input::secure_input() {
                        let _ = app.emit_to("main", "last-key", key);
                    }
                }

                if beat && tick.is_multiple_of(every(visible, 8, 5)) {
                    let language = state.ticker_settings.lock().unwrap().0.clone();
                    show_menu(&app, &language, &s.total, running);
                }
            }
            if beat {
                tick = tick.wrapping_add(1);
            }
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
    let Today {
        summary,
        since,
        top_keys,
        hour_keys,
    } = today_summary(&state)?;
    Ok(Dashboard {
        running: state.tracker.lock().unwrap().is_some(),
        total_keys: state.total_keys(),
        tracking_since: since,
        top_keys,
        totals: (&summary.total).into(),
        hourly: summary.hourly,
        hour_keys,
    })
}

#[derive(Serialize)]
struct HitStats {
    today: BTreeMap<String, u64>,
    total: BTreeMap<String, u64>,
}

fn hit_stats(conn: &Connection) -> Result<HitStats, String> {
    let err = |e: rusqlite::Error| e.to_string();
    Ok(HitStats {
        today: db::hit_counts(conn, Some(&db::local_now().0)).map_err(err)?,
        total: db::hit_counts(conn, None).map_err(err)?,
    })
}

/// Erases today's records, or all of them. What is counted but not yet saved goes too.
#[tauri::command]
async fn clear_records(state: State<'_, AppState>, all: bool) -> Result<(), String> {
    // Read before the db lock: start_inner takes the tracker, then the database.
    let running = state.tracker.lock().unwrap().is_some();
    {
        // The flush moves pending counts into the db under this lock, so none can slip back in.
        let conn = state.db.lock().unwrap();
        let (date, hour) = db::local_now();
        // Saved first: what is erased with them stays in the total the hats go by.
        let unsaved = state.pending.take();
        if let Err(e) = db::add(&conn, &date, hour, &unsaved) {
            state.pending.put_back(&unsaved);
            return Err(e.to_string());
        }
        db::clear(&conn, (!all).then_some(date.as_str())).map_err(|e| e.to_string())?;
        if running {
            db::record_start(&conn, &date, &db::local_iso(Local::now())).map_err(|e| e.to_string())?;
        }
    }
    sync_menu(&state);
    Ok(())
}

#[tauri::command]
async fn get_hits(state: State<'_, AppState>) -> Result<HitStats, String> {
    hit_stats(&state.db.lock().unwrap())
}

#[tauri::command]
async fn add_hit(state: State<'_, AppState>, kinds: Vec<String>, combo: u32) -> Result<HitStats, String> {
    // A patient cannot be hit. Locked in the same order as in rage_step: gauge, then database.
    let patient = state.rage.lock().unwrap().resting() && kinds.iter().any(|k| k == "hit");
    let conn = state.db.lock().unwrap();
    if !patient {
        db::add_hit(&conn, &db::local_now().0, &kinds, combo).map_err(|e| e.to_string())?;
    }
    hit_stats(&conn)
}

/// The character on screen has every wound it can have and waits to be revived: the gauge fills no further meanwhile.
#[tauri::command]
fn hold_rage(state: State<'_, AppState>, on: bool) {
    state.fallen.store(on, Ordering::Relaxed);
}

#[tauri::command]
fn get_rage(state: State<'_, AppState>) -> rage::View {
    state.rage.lock().unwrap().view(state.launched.elapsed())
}

#[tauri::command]
fn send_test_notification(app: AppHandle) -> Result<(), String> {
    toast::show(&app, 0, Vec::new(), true)
}

/// The toast page has its listeners up. Hats opened by an update are told only from now on.
#[tauri::command]
fn toast_ready(state: State<'_, AppState>) {
    state.toast_ready.store(true, Ordering::Relaxed);
}

#[tauri::command]
fn hide_toast(app: AppHandle) {
    toast::hide(&app);
}

#[tauri::command]
fn open_main(app: AppHandle, view: String) -> Result<(), String> {
    let page = match view.as_str() {
        "dashboard" => "dashboard",
        "settings" => "settings",
        other => return Err(format!("unknown view: {other}")),
    };
    show_main(&app, Some(page));
    Ok(())
}

#[tauri::command]
fn permission_status() -> &'static str {
    if input::permission_granted() {
        "granted"
    } else {
        "denied"
    }
}

/// `request_restart`, not `restart`: only it goes through `RunEvent::Exit`, where the counts are saved.
#[tauri::command]
fn restart_app(app: AppHandle) {
    app.request_restart()
}

#[tauri::command]
fn open_permission_settings() -> Result<(), String> {
    // Puts the app in the Input Monitoring list; asked here so no system prompt appears before the reason.
    input::request_permission();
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
async fn set_settings(app: AppHandle, state: State<'_, AppState>, settings: Settings) -> Result<(), String> {
    if settings.language != "ko" && settings.language != "en" {
        return Err(format!("unsupported language: {}", settings.language));
    }
    if !["duck", "dog", "cat"].contains(&settings.character.as_str()) {
        return Err(format!("unknown character: {}", settings.character));
    }
    if !["default", "hud"].contains(&settings.layout.as_str()) {
        return Err(format!("unknown layout: {}", settings.layout));
    }
    if !overlay::PERCENTS.contains(&settings.overlay_size) {
        return Err(format!("unknown size: {}", settings.overlay_size));
    }
    if !["system", "light", "dark"].contains(&settings.theme.as_str()) {
        return Err(format!("unknown theme: {}", settings.theme));
    }
    if !settings.hat.is_empty() && !HATS.contains(&settings.hat.as_str()) {
        return Err(format!("unknown hat: {}", settings.hat));
    }
    if !settings.title.is_empty() && !stats::UNLOCKS.iter().any(|(t, _)| *t == settings.title) {
        return Err(format!("unknown title: {}", settings.title));
    }
    let settings = {
        let conn = state.db.lock().unwrap();
        db::set_setting(&conn, "layout", &settings.layout).map_err(|e| e.to_string())?;
        db::set_setting(&conn, "language", &settings.language).map_err(|e| e.to_string())?;
        let milestone = if settings.milestone_notifications { "1" } else { "0" };
        db::set_setting(&conn, "milestone_notifications", milestone).map_err(|e| e.to_string())?;
        db::set_setting(&conn, "character", &settings.character).map_err(|e| e.to_string())?;
        db::set_setting(&conn, "theme", &settings.theme).map_err(|e| e.to_string())?;
        db::set_setting(&conn, "hat", &settings.hat).map_err(|e| e.to_string())?;
        db::set_setting(&conn, "title", &settings.title).map_err(|e| e.to_string())?;
        if let Some(p) = &settings.picture {
            picture::place(&conn, p).map_err(|e| e.to_string())?;
        }
        save_overlay(&conn, &settings)?;
        load_settings(&conn)?
    };
    apply_settings(&app, &settings);
    Ok(())
}

fn picture_changed(app: &AppHandle, conn: &Connection) -> Result<Settings, String> {
    let settings = load_settings(conn)?;
    let _ = app.emit("settings-changed", &settings);
    Ok(settings)
}

/// Takes the small PNG the settings page made from the chosen file.
#[tauri::command]
async fn set_picture(
    app: AppHandle,
    state: State<'_, AppState>,
    request: tauri::ipc::Request<'_>,
) -> Result<Settings, String> {
    let tauri::ipc::InvokeBody::Raw(png) = request.body() else {
        return Err("expected raw bytes".into());
    };
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let conn = state.db.lock().unwrap();
    picture::save(&conn, &dir, png)?;
    // Not announced: the page follows up with how the sticker is made of it, and that is what the windows show.
    load_settings(&conn)
}

#[tauri::command]
async fn remove_picture(app: AppHandle, state: State<'_, AppState>) -> Result<Settings, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let conn = state.db.lock().unwrap();
    picture::remove(&conn, &dir)?;
    picture_changed(&app, &conn)
}

#[tauri::command]
async fn get_picture(app: AppHandle) -> Result<tauri::ipc::Response, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    picture::read(&dir).map(tauri::ipc::Response::new)
}

/// The subject of the photo the settings page is showing, as one byte a pixel; empty when none was found.
#[tauri::command]
async fn cut_picture(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let tauri::ipc::InvokeBody::Raw(png) = request.body() else {
        return Err("expected raw bytes".into());
    };
    let (w, h) = picture::check(png)?;
    let png = png.clone();
    let mask = tauri::async_runtime::spawn_blocking(move || cutout::mask(&png, w as usize, h as usize));
    Ok(tauri::ipc::Response::new(mask.await.ok().flatten().unwrap_or_default()))
}

#[tauri::command]
fn hide_panel(app: AppHandle) {
    panel::hide(&app);
}

pub fn run() {
    let builder = tauri::Builder::default()
        // Must be the first plugin. A second start shows this instance's window and exits.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app, None)
        }));
    #[cfg(feature = "e2e")]
    let builder = builder.plugin(tauri_plugin_wdio_webdriver::init());
    builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Windows: tao's raw input registration keeps a low-level keyboard hook from seeing keys typed into our own window.
        .device_event_filter(tauri::DeviceEventFilter::Always)
        .on_window_event(|window, event| {
            if window.label() == panel::LABEL {
                if let tauri::WindowEvent::Focused(false) = event {
                    panel::on_focus_lost(window.app_handle());
                }
            }
            // Close hides to the tray instead of quitting.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .setup(|app| {
            #[cfg(target_os = "macos")]
            input::watch_input_source(); // setup runs on the main thread, which these calls need
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = db::open(dir.join("desktrace.sqlite"))?;
            migrate_hat(&conn)?;
            lock_hats(&conn)?;
            let keys_before = db::total_keys(&conn)?;
            let Settings {
                language,
                overlay: over,
                overlay_size,
                theme,
                milestone_notifications,
                ..
            } = load_settings(&conn)?;
            // Before any page draws, so that the other theme never flashes.
            app.handle().set_theme(forced_theme(&theme));
            app.manage(overlay::Overlay::new(over, overlay_size));
            app.manage(AppState {
                app: app.handle().clone(),
                db: Arc::new(Mutex::new(conn)),
                pending: Arc::new(Pending::default()),
                tracker: Mutex::new(None),
                wanted: AtomicBool::new(true),
                rage: Mutex::default(),
                fallen: AtomicBool::new(false),
                launched: Instant::now(),
                keys_before,
                toast_ready: AtomicBool::new(false),
                ticker_settings: Mutex::new((language.clone(), milestone_notifications)),
            });

            // Texts are written by refresh_menu below, in the app language.
            let item = |id: &str, enabled: bool| MenuItem::with_id(app, id, "", enabled, None::<&str>);
            let keys = item("keys", false)?;
            let clicks = item("clicks", false)?;
            let dist = item("dist", false)?;
            let wheel = item("wheel", false)?;
            let toggle = CheckMenuItem::with_id(app, "toggle", "", true, false, None::<&str>)?;
            let over = CheckMenuItem::with_id(app, "overlay", "", true, false, None::<&str>)?;
            let dashboard = item("dashboard", true)?;
            let settings = item("settings", true)?;
            let quit = item("quit", true)?;
            let menu = MenuBuilder::new(app)
                .item(&keys)
                .item(&clicks)
                .item(&dist)
                .item(&wheel)
                .separator()
                .item(&toggle)
                .item(&over)
                .item(&dashboard)
                .item(&settings)
                .separator()
                .item(&quit)
                .build()?;
            TrayIconBuilder::with_id("tray")
                .icon_templated(Image::from_bytes(tray_pose::frame(Pose::Still))?)
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(on_menu)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        rect,
                        ..
                    } = event
                    {
                        let icon = panel::icon_rect(tray, rect.position, rect.size);
                        panel::on_tray_click(tray.app_handle(), icon);
                    }
                })
                .build(app)?;
            app.manage(TrayItems {
                keys,
                clicks,
                dist,
                wheel,
                toggle,
                overlay: over,
                dashboard,
                settings,
                quit,
            });
            // `tauri dev` only: room under the app for the "모션 보기" panel (dev-panel.css), cut to the screen below.
            if let Some(w) = app.get_webview_window("main").filter(|_| tauri::is_dev()) {
                let _ = w.set_size(tauri::LogicalSize::new(880.0, 1020.0));
            }
            fit_main_window(app.handle());
            #[cfg(target_os = "macos")]
            if let Some(w) = app.get_webview_window("main") {
                native::follow_display(&w); // the 3D stage is drawn at the screen's own rate
            }
            #[cfg(all(feature = "e2e", target_os = "macos"))]
            if let Some(w) = app.get_webview_window("main") {
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
                native::go_dark(&w);
                let _ = w.show();
            }
            show_name(app.handle(), &language);
            refresh_menu(app.handle(), &language);

            toast::create(app.handle())?;
            app.manage(toast::Generation::default());
            app.manage(drawer::Drawer::default());
            app.manage(update::Pending::default());
            update::spawn_check(app.handle().clone());
            panel::create(app.handle())?;
            app.manage(panel::PanelState::default());
            // Not under e2e, which must not put anything on the screen.
            if !cfg!(feature = "e2e") {
                overlay::create(app.handle())?;
                overlay::spawn(app.handle().clone());
            }
            spawn_ticker(app.handle().clone());
            spawn_tray(app.handle().clone());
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
            autostart::get_autostart,
            autostart::set_autostart,
            autostart::open_login_items,
            set_settings,
            set_picture,
            remove_picture,
            get_picture,
            cut_picture,
            send_test_notification,
            hide_toast,
            toast_ready,
            update::check_update,
            update::install_update,
            open_main,
            drawer::set_side_panel,
            hide_panel,
            get_hits,
            add_hit,
            get_rage,
            hold_rage,
            clear_records,
            overlay::get_overlay,
            overlay::overlay_hit,
            overlay::overlay_hand,
            overlay::overlay_seen,
            overlay::overlay_drag,
            overlay::overlay_resting,
            overlay::overlay_menu,
            overlay::overlay_settings
        ])
        .build(tauri::generate_context!())
        .expect("error while running Keyduck")
        .run(|app, event| match event {
            // Saves what was counted since the last flush. Quit and restart both end here.
            tauri::RunEvent::Exit => {
                if let Some(state) = app.try_state::<AppState>() {
                    user_stop(&state);
                }
            }
            // The Dock icon was clicked.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { .. } => show_main(app, None),
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn periodic_jobs_run_less_often_while_nothing_is_visible() {
        assert_eq!((every(true, 4, 3), every(false, 4, 3)), (4, 3));
        // Hidden: 3 beats of 1s for permissions, 5 for the tray; both within a few seconds.
        assert!(IDLE_BEAT * 3 <= Duration::from_secs(3) && IDLE_BEAT * 5 <= Duration::from_secs(5));
    }

    #[test]
    fn a_paused_window_gets_the_counts_once_when_the_date_changes() {
        let mut seen = "2026-12-07".to_string();
        assert!(!date_changed(&mut seen, "2026-12-07"));
        assert!(date_changed(&mut seen, "2026-12-08"));
        assert!(!date_changed(&mut seen, "2026-12-08"));
    }

    #[test]
    fn counts_go_to_a_window_on_screen_and_catch_it_up_when_it_comes_back() {
        let counts = |keys| {
            let payload = CountsPayload {
                keys,
                total_keys: keys,
                clicks: Clicks {
                    left: 0,
                    right: 0,
                    middle: 0,
                },
                distance_m: 0.0,
                wheel_turns: 0.0,
                tracking_since: None,
                top_keys: Vec::new(),
                hour: [0; 24],
                hour_keys: Vec::new(),
            };
            (0, payload)
        };
        let mut feed = Feed::default();
        assert_eq!(feed.take(true, true, false, &counts(1)), Some(false));
        assert_eq!(feed.take(true, true, false, &counts(1)), None, "nothing new");
        assert_eq!(feed.take(false, true, false, &counts(5)), None, "off screen");
        assert_eq!(feed.take(true, true, false, &counts(5)), Some(true));
        assert_eq!(feed.take(true, true, false, &counts(6)), Some(false));
        // Paused: one catch up, then quiet until counting goes on.
        assert_eq!(feed.take(false, false, false, &counts(6)), None);
        assert_eq!(feed.take(true, false, false, &counts(6)), Some(true));
        assert_eq!(feed.take(true, false, false, &counts(6)), None);
        assert_eq!(feed.take(true, false, true, &counts(0)), Some(false), "a new day");
        assert_eq!(feed.take(true, true, false, &counts(0)), Some(false), "resumed");
    }

    #[test]
    fn the_screen_mode_follows_the_system_until_one_is_chosen() {
        let conn = db::open(":memory:").unwrap();
        assert_eq!(load_settings(&conn).unwrap().theme, "system");
        assert_eq!(forced_theme("system"), None);
        for (saved, theme) in [("light", Theme::Light), ("dark", Theme::Dark)] {
            db::set_setting(&conn, "theme", saved).unwrap();
            assert_eq!(load_settings(&conn).unwrap().theme, saved);
            assert_eq!(forced_theme(saved), Some(theme));
        }
    }

    #[test]
    fn the_bubble_and_the_treatment_buttons_are_on_until_turned_off_and_stay_so_after_a_restart() {
        let path = std::env::temp_dir().join(format!("keyduck-settings-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let shown = |s: &Settings| (s.overlay_bubble, s.show_cure);
        let mut settings = load_settings(&db::open(&path).unwrap()).unwrap();
        assert_eq!(shown(&settings), (true, true), "nothing saved");
        for on in [false, true] {
            (settings.overlay_bubble, settings.show_cure) = (on, on);
            save_overlay(&db::open(&path).unwrap(), &settings).unwrap();
            assert_eq!(shown(&load_settings(&db::open(&path).unwrap()).unwrap()), (on, on));
        }
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn the_extra_a_keycap_wore_becomes_the_hat_and_only_once() {
        let saved = |on: bool, deco: &str| {
            format!(
                r#"{{"id":1,"on":{on},"region":null,"color":"","ears":"","deco":"{deco}","zoom":1.0,"x":0.0,"y":0.0}}"#
            )
        };
        for (picture, hat) in [
            (Some(saved(true, "sprout")), "sprout"),
            (Some(saved(true, "bow")), "bow"),
            (Some(saved(true, "")), ""),
            (Some(saved(false, "bow")), ""),      // put away: not being worn
            (Some("17 1.5 0.1 -0.2".into()), ""), // as 1.4 wrote it
            (None, ""),
        ] {
            let conn = db::open(":memory:").unwrap();
            if let Some(p) = &picture {
                db::set_setting(&conn, "picture", p).unwrap();
            }
            migrate_hat(&conn).unwrap();
            migrate_hat(&conn).unwrap();
            assert_eq!(load_settings(&conn).unwrap().hat, hat, "{picture:?}");
        }
        // A hat chosen since, none included, is never overwritten by the old extra.
        let conn = db::open(":memory:").unwrap();
        db::set_setting(&conn, "picture", &saved(true, "bow")).unwrap();
        for hat in ["crown", ""] {
            db::set_setting(&conn, "hat", hat).unwrap();
            migrate_hat(&conn).unwrap();
            assert_eq!(load_settings(&conn).unwrap().hat, hat);
        }
    }

    #[test]
    fn only_a_worn_sprout_stays_on_once_hats_have_to_be_earned() {
        for (keys, worn, hat, kept) in [
            (0, "sprout", "sprout", true),
            (0, "egg", "", false),
            (49_999, "egg", "", false),
            (50_000, "egg", "egg", false),
            (0, "bow", "bow", false),
            (0, "", "", false),
        ] {
            let conn = db::open(":memory:").unwrap();
            let (date, hour) = db::local_now();
            db::add(
                &conn,
                &date,
                hour,
                &Delta {
                    keys,
                    ..Default::default()
                },
            )
            .unwrap();
            db::set_setting(&conn, "hat", worn).unwrap();
            lock_hats(&conn).unwrap();
            let s = load_settings(&conn).unwrap();
            assert_eq!((s.hat.as_str(), s.sprout_kept), (hat, kept), "{keys} {worn}");
            // Only the first time: a sprout put on later is not one from before.
            db::set_setting(&conn, "hat", "sprout").unwrap();
            lock_hats(&conn).unwrap();
            assert_eq!(load_settings(&conn).unwrap().sprout_kept, kept);
        }
    }

    #[test]
    fn opened_hats_are_told_of_together_and_never_again_after_a_restart() {
        let path = std::env::temp_dir().join(format!("keyduck-hats-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let launch = |total| {
            let conn = db::open(&path).unwrap();
            let mut announced = hats_announced(&conn);
            announce_hats(&conn, &mut announced, total)
        };
        assert!(launch(9_999).is_empty());
        assert_eq!(launch(120_000), ["sprout", "egg", "tangerine"]);
        assert!(launch(120_000).is_empty());
        assert_eq!(launch(200_000), ["beanie"]);
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn menu_labels_follow_the_language() {
        let total = Delta {
            keys: 12_345,
            left: 1,
            right: 2,
            middle: 3,
            wheel_turns: 4.25,
            ..Default::default()
        };
        assert_eq!(
            menu_labels("ko", &total, true),
            [
                "키 입력: 12,345",
                "클릭: 6",
                "마우스 이동: 0.0 m",
                "휠: 4.2바퀴",
                "지켜보는 중 👀",
                "화면에 캐릭터 띄우기",
                "대시보드 열기",
                "설정",
                "종료"
            ]
        );
        assert_eq!(
            menu_labels("en", &total, false),
            [
                "Keys: 12,345",
                "Clicks: 6",
                "Mouse: 0.0 m",
                "Wheel: 4.2 turns",
                "Slacking off",
                "Character on screen",
                "Open dashboard",
                "Settings",
                "Quit"
            ]
        );
    }

    /// Gauge and records together, as rage_step uses them.
    #[test]
    fn every_full_gauge_is_recorded_and_none_as_a_visit() {
        let conn = db::open(":memory:").unwrap();
        let mut gauge = rage::Rage::default();
        gauge.step(Duration::ZERO, 0, true);
        for i in 1..=40u64 {
            let now = Duration::from_secs(i * 30);
            gauge.step(now, (i - 1) * 500 + i, true);
            assert!(gauge.step(now, i * 500 + i, true));
            record_blow(&conn, &mut gauge, now).unwrap();
        }
        let total = db::hit_counts(&conn, None).unwrap();
        assert_eq!(total["boom"] + total.get("tired").copied().unwrap_or(0), 40);
        assert!(!total.contains_key("hospital"));
    }

    #[test]
    fn crossing_ten_thousand_shows_one_toast_for_10000() {
        let mut emitted = Vec::new();
        let mut toasts = Vec::new();
        report_milestones(
            9_980,
            10_130,
            true,
            |m| emitted.push(m),
            |m| {
                toasts.push(m);
                Ok(())
            },
        );
        assert_eq!(emitted, vec![10_000]);
        assert_eq!(toasts, vec![10_000]);
    }

    #[test]
    fn disabled_milestones_emit_but_do_not_notify() {
        let mut emitted = 0;
        report_milestones(
            9_980,
            10_130,
            false,
            |_| emitted += 1,
            |_| panic!("must not show a toast"),
        );
        assert_eq!(emitted, 1);
    }

    #[test]
    fn failed_toast_is_reported_and_counting_continues() {
        let mut emitted = Vec::new();
        report_milestones(
            9_980,
            10_130,
            true,
            |m| emitted.push(m),
            |_| Err("toast window is missing".into()),
        );
        assert_eq!(emitted, vec![10_000], "the emit still happens when the toast fails");
    }

    /// DB rows -> day summary -> crossing -> banner call: the same path the ticker takes.
    #[test]
    fn db_totals_cross_the_milestone_through_the_ticker_path() {
        let conn = db::open(":memory:").unwrap();
        let (date, hour) = db::local_now();
        db::add(
            &conn,
            &date,
            hour,
            &Delta {
                keys: 9_980,
                ..Default::default()
            },
        )
        .unwrap();
        let total = |conn: &Connection| summarize(&db::day_rows(conn, &date).unwrap()).total.keys;
        let last = total(&conn);
        db::add(
            &conn,
            &date,
            hour,
            &Delta {
                keys: 150,
                ..Default::default()
            },
        )
        .unwrap();
        let now = total(&conn);
        let mut toasts = Vec::new();
        report_milestones(
            last,
            now,
            true,
            |_| {},
            |m| {
                toasts.push(m);
                Ok(())
            },
        );
        assert_eq!(toasts, vec![10_000]);
    }
}
