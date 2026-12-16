//! The character over the desktop: a see-through window that never takes the keyboard. This file decides
//! where it is and whether it shows; the page (src/overlay.ts) draws it and says where the pointer hits it.
//! The character is on both windows when both are up; the state (marks, blows, treatment) is the holder's: the
//! dashboard's while that is open, this one otherwise.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use rusqlite::Connection;
use serde::Serialize;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::placement::{Area, Display};
use crate::{db, on_screen, panel, AppState};

pub const LABEL: &str = "overlay";
pub const SIZES: [&str; 5] = ["xsmall", "small", "medium", "large", "xlarge"];
/// Room around the character for the bubble above or below it and the kit beside it, in points.
const BUBBLE: f64 = 90.0;
const SIDE: f64 = 60.0;
const MIN_WIDTH: f64 = 320.0;
/// How far the drawn character reaches from its middle, in box sides: left, right, top, bottom. This much of it
/// stays on screen; the rest of its box is empty and may hang over the edge.
const REACH: [f64; 4] = [0.42, 0.42, 0.45, 0.44];
/// While it is down or being treated: the drip, the tub and the doctor's desk spread wider. It is shown moved in
/// by this, and goes back after.
const RESTING: [f64; 4] = [0.57, 0.57, 0.6, 0.5];
/// From the corner of the work area, the first time.
const MARGIN: f64 = 16.0;

const DRAGGING: Duration = Duration::from_millis(16);
/// The pointer is over the window: what it hits decides where clicks go.
const WATCHING: Duration = Duration::from_millis(40);
/// The pointer is elsewhere: only its arrival and the dashboard's coming and going are waited for.
const AWAY: Duration = Duration::from_millis(100);
const HIDDEN: Duration = Duration::from_millis(150);
const DISPLAYS_EVERY: Duration = Duration::from_secs(1);

/// Side of the square the character is framed in, in points.
fn box_pt(size: &str) -> f64 {
    match size {
        "xsmall" => 105.0,
        "small" => 140.0,
        "large" => 260.0,
        "xlarge" => 350.0,
        _ => 190.0,
    }
}

fn window_pt(size: &str) -> (f64, f64) {
    let side = box_pt(size);
    ((side + 2.0 * SIDE).max(MIN_WIDTH), side + 2.0 * BUBBLE)
}

/// From the character's middle to the edges of the work area, in points: the page turns the bubble and the kit
/// to the side that has room.
#[derive(Clone, Copy, PartialEq, Serialize)]
pub struct Room {
    size: f64,
    left: f64,
    right: f64,
    top: f64,
    bottom: f64,
    /// No other display lies beyond that side: left, right, top, bottom.
    walls: [bool; 4],
}

struct Inner {
    enabled: bool,
    size: String,
    holder: &'static str,
    room: Option<Room>,
    drag: bool,
    resting: bool,
}

pub struct Overlay(Mutex<Inner>);

impl Overlay {
    pub fn new(enabled: bool, size: String) -> Self {
        Overlay(Mutex::new(Inner {
            enabled,
            size,
            holder: "main",
            room: None,
            drag: false,
            resting: false,
        }))
    }

    pub fn enabled(&self) -> bool {
        self.0.lock().unwrap().enabled
    }

    pub fn set(&self, enabled: bool, size: &str) {
        let mut inner = self.0.lock().unwrap();
        inner.enabled = enabled;
        inner.size = size.into();
    }
}

#[derive(Serialize)]
pub struct Snapshot {
    holder: &'static str,
    room: Option<Room>,
}

#[tauri::command]
pub fn get_overlay(overlay: State<'_, Overlay>) -> Snapshot {
    let inner = overlay.0.lock().unwrap();
    Snapshot {
        holder: inner.holder,
        room: inner.room,
    }
}

/// Clicks land on the window only while the pointer is over the character or its button.
#[tauri::command]
pub fn overlay_hit(window: WebviewWindow, solid: bool) -> Result<(), String> {
    if window.label() != LABEL {
        return Ok(());
    }
    os::click_through(&window, !solid).map_err(|e| e.to_string())
}

/// The character is picked up or let go; while it is held the window goes with the pointer.
#[tauri::command]
pub fn overlay_drag(overlay: State<'_, Overlay>, on: bool) {
    overlay.0.lock().unwrap().drag = on;
}

/// The character is down or being treated, or up again.
#[tauri::command]
pub fn overlay_resting(overlay: State<'_, Overlay>, on: bool) {
    overlay.0.lock().unwrap().resting = on;
}

/// The right click menu. Its choices arrive in lib.rs `on_menu`.
#[tauri::command]
pub fn overlay_menu(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    overlay: State<'_, Overlay>,
    title: String,
    tools: Vec<(String, String)>,
    tool: String,
) -> Result<(), String> {
    let language = crate::load_settings(&state.db.lock().unwrap())?.language;
    let size = overlay.0.lock().unwrap().size.clone();
    let bubble = crate::load_settings(&state.db.lock().unwrap())?.overlay_bubble;
    let ko = language == "ko";
    let menu = || -> tauri::Result<Menu<tauri::Wry>> {
        let names = if ko {
            ["아주 작게", "작게", "보통", "크게", "아주 크게"]
        } else {
            ["Extra small", "Small", "Medium", "Large", "Extra large"]
        };
        // Small grey titles over each group of choices.
        let [sizes, items, screen] = if ko {
            ["크기", "아이템", "화면"]
        } else {
            ["Size", "Items", "Screen"]
        };
        let menu = Menu::new(&app)?;
        menu.append(&PredefinedMenuItem::section_header(&app, sizes)?)?;
        for (id, name) in SIZES.iter().zip(names) {
            let on = *id == size;
            menu.append(&CheckMenuItem::with_id(
                &app,
                format!("size-{id}"),
                name,
                true,
                on,
                None::<&str>,
            )?)?;
        }
        menu.append(&PredefinedMenuItem::separator(&app)?)?;
        menu.append(&PredefinedMenuItem::section_header(&app, items)?)?;
        // The page names what is in the dashboard's picker, and says which one is chosen.
        let picker = Submenu::new(&app, &title, true)?;
        for (id, name) in &tools {
            picker.append(&CheckMenuItem::with_id(
                &app,
                format!("tool-{id}"),
                name,
                true,
                *id == tool,
                None::<&str>,
            )?)?;
        }
        menu.append(&picker)?;
        menu.append(&PredefinedMenuItem::separator(&app)?)?;
        menu.append(&PredefinedMenuItem::section_header(&app, screen)?)?;
        let open = if ko { "대시보드 열기" } else { "Open dashboard" };
        let hide = if ko { "오버레이 숨기기" } else { "Hide overlay" };
        let talk = if ko { "말풍선 보이기" } else { "Speech bubble" };
        menu.append(&CheckMenuItem::with_id(
            &app,
            "overlay-bubble",
            talk,
            true,
            bubble,
            None::<&str>,
        )?)?;
        menu.append(&MenuItem::with_id(&app, "dashboard", open, true, None::<&str>)?)?;
        menu.append(&MenuItem::with_id(&app, "overlay-hide", hide, true, None::<&str>)?)?;
        Ok(menu)
    };
    menu()
        .and_then(|menu| window.popup_menu(&menu))
        .map_err(|e| e.to_string())
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let (w, h) = window_pt("medium");
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title("Keyduck")
        .inner_size(w, h)
        .decorations(false)
        .resizable(false)
        .maximizable(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .focusable(false)
        .focused(false)
        .accept_first_mouse(true)
        .transparent(true)
        .shadow(false)
        .visible(false)
        .build()?;
    os::set_up(&window)?;
    Ok(())
}

/// Showing, hiding and click-through. On Windows these go to Win32 directly: tao's own calls rewrite the window's
/// styles (with the one that puts it on the taskbar and in Alt+Tab) and show it with activation, which would take
/// the keyboard from the app being typed in. So tao must change nothing on this window once it is set up: a change
/// would bring its styles back, and hide the window, which to tao was never shown.
#[cfg(target_os = "windows")]
mod os {
    use tauri::WebviewWindow;
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE, HWND_TOPMOST, SWP_NOACTIVATE,
        SWP_NOMOVE, SWP_NOSIZE, SW_HIDE, SW_SHOWNOACTIVATE, WS_EX_APPWINDOW, WS_EX_LAYERED, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
    };

    const THROUGH: u32 = WS_EX_TRANSPARENT | WS_EX_LAYERED;

    fn hwnd(window: &WebviewWindow) -> tauri::Result<HWND> {
        Ok(window.hwnd()?.0)
    }

    fn restyle(window: &WebviewWindow, set: u32, clear: u32) -> tauri::Result<()> {
        let window = hwnd(window)?;
        // Reads and writes one value of a window this process owns.
        unsafe {
            let style = GetWindowLongPtrW(window, GWL_EXSTYLE) as u32;
            SetWindowLongPtrW(window, GWL_EXSTYLE, ((style & !clear) | set) as isize);
        }
        Ok(())
    }

    /// While it is still hidden: a tool window is on neither the taskbar nor Alt+Tab.
    pub fn set_up(window: &WebviewWindow) -> tauri::Result<()> {
        restyle(window, WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | THROUGH, WS_EX_APPWINDOW)
    }

    pub fn click_through(window: &WebviewWindow, on: bool) -> tauri::Result<()> {
        if on {
            restyle(window, THROUGH, 0)
        } else {
            restyle(window, 0, THROUGH)
        }
    }

    pub fn show(window: &WebviewWindow) -> tauri::Result<()> {
        let window = hwnd(window)?;
        // Neither call activates.
        unsafe {
            ShowWindow(window, SW_SHOWNOACTIVATE);
            SetWindowPos(
                window,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
        Ok(())
    }

    pub fn hide(window: &WebviewWindow) -> tauri::Result<()> {
        let window = hwnd(window)?;
        unsafe { ShowWindow(window, SW_HIDE) };
        Ok(())
    }
}

#[cfg(not(target_os = "windows"))]
mod os {
    use tauri::WebviewWindow;

    pub fn set_up(window: &WebviewWindow) -> tauri::Result<()> {
        click_through(window, true)?;
        #[cfg(target_os = "macos")]
        crate::native::float_beside_apps(window);
        Ok(())
    }

    pub fn click_through(window: &WebviewWindow, on: bool) -> tauri::Result<()> {
        window.set_ignore_cursor_events(on)
    }

    pub fn show(window: &WebviewWindow) -> tauri::Result<()> {
        window.show()
    }

    pub fn hide(window: &WebviewWindow) -> tauri::Result<()> {
        window.hide()
    }
}

/// Which displays there are: a place is remembered for each such set.
fn signature(displays: &[Display]) -> String {
    let mut all: Vec<String> = displays
        .iter()
        .map(|d| format!("{},{},{},{}", d.bounds.x, d.bounds.y, d.bounds.w, d.bounds.h))
        .collect();
    all.sort();
    all.join(";")
}

/// The display a point is on, or the nearest one when its display is gone.
fn nearest(displays: &[Display], p: (i32, i32)) -> Option<Display> {
    let away = |d: &Display| {
        let dx = (d.bounds.x - p.0).max(p.0 - (d.bounds.x + d.bounds.w)).max(0) as i64;
        let dy = (d.bounds.y - p.1).max(p.1 - (d.bounds.y + d.bounds.h)).max(0) as i64;
        dx * dx + dy * dy
    };
    displays.iter().min_by_key(|d| away(d)).copied()
}

/// The character's middle, moved as little as it takes to keep what it reaches inside a work area.
fn keep_inside(displays: &[Display], p: (i32, i32), side_pt: f64, reach: [f64; 4]) -> Option<(i32, i32)> {
    let d = nearest(displays, p)?;
    let [left, right, top, bottom] = reach.map(|r| (r * side_pt * d.per_pt).round() as i32);
    let fit = |v: i32, lo: i32, hi: i32| v.clamp(lo, hi.max(lo));
    let Area { x, y, w, h } = d.work;
    Some((fit(p.0, x + left, x + w - right), fit(p.1, y + top, y + h - bottom)))
}

/// Bottom right of the primary display.
fn first_place(displays: &[Display], side_pt: f64) -> Option<(i32, i32)> {
    let d = displays.first()?;
    let inset = ((side_pt / 2.0 + MARGIN) * d.per_pt).round() as i32;
    Some((d.work.x + d.work.w - inset, d.work.y + d.work.h - inset))
}

/// The sides of a display with nothing beyond them, level with `p`: left, right, top, bottom.
fn walls(displays: &[Display], d: Display, p: (i32, i32)) -> [bool; 4] {
    let Area { x, y, w, h } = d.bounds;
    [(x - 1, p.1), (x + w, p.1), (p.0, y - 1), (p.0, y + h)].map(|(px, py)| {
        !displays.iter().any(|o| {
            let b = o.bounds;
            (b.x..b.x + b.w).contains(&px) && (b.y..b.y + b.h).contains(&py)
        })
    })
}

fn room(displays: &[Display], display: Display, centre: (i32, i32), side_pt: f64) -> Room {
    let Area { x, y, w, h } = display.work;
    let pt = |v: i32| (v as f64 / display.per_pt).round();
    Room {
        size: side_pt,
        left: pt(centre.0 - x),
        right: pt(x + w - centre.0),
        top: pt(centre.1 - y),
        bottom: pt(y + h - centre.1),
        walls: walls(displays, display, centre),
    }
}

fn saved_place(conn: &Connection, signature: &str) -> Option<(i32, i32)> {
    let text = db::get_setting(conn, &format!("overlay_at:{signature}")).ok()??;
    let (x, y) = text.split_once(',')?;
    Some((x.parse().ok()?, y.parse().ok()?))
}

fn save_place(app: &AppHandle, signature: &str, (x, y): (i32, i32)) {
    let state = app.state::<AppState>();
    let conn = state.db.lock().unwrap();
    if let Err(e) = db::set_setting(&conn, &format!("overlay_at:{signature}"), &format!("{x},{y}")) {
        eprintln!("failed to save the character's place: {e}");
    }
}

/// Windows: a full screen app on the character's display. macOS needs no check: the window stays off other
/// apps' full screen spaces (native.rs).
#[cfg(target_os = "windows")]
fn covered_by_fullscreen((x, y): (i32, i32)) -> bool {
    use windows_sys::Win32::Foundation::{POINT, RECT};
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect, IsZoomed, GWL_STYLE, WS_CAPTION,
    };

    // Plain Win32 reads into local structs of the stated sizes.
    unsafe {
        let front = GetForegroundWindow();
        if front.is_null() {
            return false;
        }
        let mut class = [0u16; 32];
        let len = GetClassNameW(front, class.as_mut_ptr(), class.len() as i32).max(0) as usize;
        // The desktop itself covers the screen too, and so do the Start menu, search and Task View.
        const SHELL: [&str; 5] = [
            "Progman",
            "WorkerW",
            "Windows.UI.Core.CoreWindow",
            "XamlExplorerHostIslandWindow",
            "MultitaskingViewFrame",
        ];
        if SHELL.contains(&String::from_utf16_lossy(&class[..len]).as_str()) {
            return false;
        }
        // A maximised window reaches past the screen too when the taskbar hides itself, or has none. A full
        // screen app drops the title bar.
        if IsZoomed(front) != 0 && GetWindowLongPtrW(front, GWL_STYLE) as u32 & WS_CAPTION == WS_CAPTION {
            return false;
        }
        let monitor = MonitorFromWindow(front, MONITOR_DEFAULTTONEAREST);
        if monitor != MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST) {
            return false;
        }
        let mut info: MONITORINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        let mut rect: RECT = std::mem::zeroed();
        if GetMonitorInfoW(monitor, &mut info) == 0 || GetWindowRect(front, &mut rect) == 0 {
            return false;
        }
        let m = info.rcMonitor;
        rect.left <= m.left && rect.top <= m.top && rect.right >= m.right && rect.bottom >= m.bottom
    }
}

#[cfg(not(target_os = "windows"))]
fn covered_by_fullscreen(_: (i32, i32)) -> bool {
    false
}

#[derive(Default)]
struct Loop {
    displays: Vec<Display>,
    signature: String,
    read: Option<Instant>,
    centre: Option<(i32, i32)>,
    /// Pointer minus centre while the character is held.
    grab: Option<(i32, i32)>,
    /// What the window was last set to: centre and size.
    placed: Option<((i32, i32), String)>,
    shown: bool,
    pointer: Option<(f64, f64)>,
}

/// Shows, hides and moves the window, and tells the page where the pointer is over it.
pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || {
        let mut at = Loop::default();
        loop {
            let wait = step(&app, &mut at).unwrap_or_else(|e| {
                eprintln!("overlay: {e}");
                DISPLAYS_EVERY
            });
            std::thread::sleep(wait);
        }
    });
}

fn step(app: &AppHandle, at: &mut Loop) -> Result<Duration, String> {
    let overlay = app.state::<Overlay>();
    let window = app.get_webview_window(LABEL).ok_or("the window is missing")?;
    let (enabled, size, drag, resting) = {
        let inner = overlay.0.lock().unwrap();
        (inner.enabled, inner.size.clone(), inner.drag, inner.resting)
    };
    let holder = if enabled && !on_screen(app, "main") {
        LABEL
    } else {
        "main"
    };
    if std::mem::replace(&mut overlay.0.lock().unwrap().holder, holder) != holder {
        let _ = app.emit("holder", holder);
    }

    if enabled && (at.read.is_none_or(|t| t.elapsed() >= DISPLAYS_EVERY) || !at.shown) {
        let (displays, _) = panel::desktop(app)?;
        let signature = signature(&displays);
        if signature != at.signature {
            let saved = saved_place(&app.state::<AppState>().db.lock().unwrap(), &signature);
            at.centre = saved.or(at.centre).or_else(|| first_place(&displays, box_pt(&size)));
            // Kept even if never dragged, so that these displays coming back bring the character back.
            if saved.is_none() {
                if let Some(start) = at.centre.and_then(|c| keep_inside(&displays, c, box_pt(&size), REACH)) {
                    save_place(app, &signature, start);
                }
            }
            at.signature = signature;
            at.placed = None;
        }
        at.displays = displays;
        at.read = Some(Instant::now());
    }

    let visible = enabled && !at.centre.is_some_and(covered_by_fullscreen);
    if !visible {
        if std::mem::take(&mut at.shown) {
            os::hide(&window).map_err(|e| e.to_string())?;
            overlay.0.lock().unwrap().drag = false;
            at.grab = None;
        }
        return Ok(HIDDEN);
    }

    let side = box_pt(&size);
    let cursor = app.cursor_position().map_err(|e| e.to_string())?;
    // The same units as panel::desktop: points on macOS, pixels on Windows.
    let unit = if cfg!(target_os = "macos") {
        app.primary_monitor()
            .map_err(|e| e.to_string())?
            .ok_or("no display found")?
            .scale_factor()
    } else {
        1.0
    };
    let cursor = ((cursor.x / unit).round() as i32, (cursor.y / unit).round() as i32);
    let before = at.centre.ok_or("no display found")?;
    let wanted = if drag {
        let grab = *at.grab.get_or_insert((cursor.0 - before.0, cursor.1 - before.1));
        (cursor.0 - grab.0, cursor.1 - grab.1)
    } else {
        before
    };
    let centre = keep_inside(&at.displays, wanted, side, REACH).ok_or("no display found")?;
    at.centre = Some(centre);
    // Let go: the place is kept.
    if !drag && at.grab.take().is_some() {
        save_place(app, &at.signature, centre);
    }

    // Moved in while resting, without moving the place it was left at.
    let centre = if resting {
        keep_inside(&at.displays, centre, side, RESTING).ok_or("no display found")?
    } else {
        centre
    };
    let display = nearest(&at.displays, centre).ok_or("no display found")?;
    let (w, h) = window_pt(&size);
    let origin = (
        centre.0 - (w * display.per_pt / 2.0).round() as i32,
        centre.1 - (h * display.per_pt / 2.0).round() as i32,
    );
    if at.placed.as_ref() != Some(&(centre, size.clone())) {
        window.set_size(LogicalSize::new(w, h)).map_err(|e| e.to_string())?;
        panel::move_to(&window, origin.0, origin.1)?;
        at.placed = Some((centre, size));
    }
    let room = room(&at.displays, display, centre, side);
    if overlay.0.lock().unwrap().room.replace(room) != Some(room) {
        let _ = app.emit_to(LABEL, "overlay-room", room);
    }
    if !at.shown {
        os::show(&window).map_err(|e| e.to_string())?;
        at.shown = true;
    }

    let local = (
        (cursor.0 - origin.0) as f64 / display.per_pt,
        (cursor.1 - origin.1) as f64 / display.per_pt,
    );
    let pointer = (local.0 >= 0.0 && local.0 < w && local.1 >= 0.0 && local.1 < h).then_some(local);
    if pointer != at.pointer {
        at.pointer = pointer;
        if pointer.is_none() && !drag {
            os::click_through(&window, true).map_err(|e| e.to_string())?;
        }
        let _ = app.emit_to(LABEL, "overlay-cursor", pointer);
    }
    Ok(match (drag, pointer) {
        (true, _) => DRAGGING,
        (false, Some(_)) => WATCHING,
        (false, None) => AWAY,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A macOS display in points, 37 pt menu bar.
    fn mac(x: i32, y: i32, w: i32, h: i32) -> Display {
        Display {
            bounds: Area { x, y, w, h },
            work: Area {
                x,
                y: y + 37,
                w,
                h: h - 37,
            },
            per_pt: 1.0,
            tray_scale: 2.0,
        }
    }

    #[test]
    fn it_starts_at_the_bottom_right_of_the_primary_display() {
        let displays = [mac(0, 0, 1512, 982), mac(1512, 0, 3008, 1692)];
        assert_eq!(first_place(&displays, 190.0), Some((1512 - 111, 982 - 111)));
    }

    #[test]
    fn it_stays_whole_inside_the_work_area() {
        let displays = [mac(0, 0, 1512, 982)];
        assert_eq!(keep_inside(&displays, (5000, -50), 190.0, REACH), Some((1432, 37 + 86)));
    }

    #[test]
    fn with_its_display_gone_it_goes_to_the_nearest_one() {
        let displays = [mac(0, 0, 1512, 982)];
        assert_eq!(keep_inside(&displays, (3000, 500), 190.0, REACH), Some((1432, 500)));
    }

    #[test]
    fn each_set_of_displays_has_its_own_place() {
        let a = mac(0, 0, 1512, 982);
        let b = mac(1512, 0, 3008, 1692);
        assert_eq!(signature(&[a, b]), signature(&[b, a]));
        assert_ne!(signature(&[a, b]), signature(&[a]));
        let conn = db::open(":memory:").unwrap();
        db::set_setting(&conn, &format!("overlay_at:{}", signature(&[a])), "-20,300").unwrap();
        assert_eq!(saved_place(&conn, &signature(&[a])), Some((-20, 300)));
        assert_eq!(saved_place(&conn, &signature(&[a, b])), None);
    }

    #[test]
    fn the_room_is_measured_in_points_to_the_work_area() {
        let d = mac(0, 0, 1512, 982);
        let got = room(&[d], d, (1400, 137), 190.0);
        assert_eq!(
            (got.left, got.right, got.top, got.bottom),
            (1400.0, 112.0, 100.0, 845.0)
        );
    }

    #[test]
    fn a_side_with_another_display_beyond_it_is_no_wall() {
        let (a, b) = (mac(0, 0, 1512, 982), mac(1512, 0, 1920, 1080));
        assert_eq!(walls(&[a, b], a, (1400, 500)), [true, false, true, true]);
        assert_eq!(walls(&[a, b], b, (1600, 500)), [false, true, true, true]);
        // Below where the two meet, the taller one's side is open desktop no longer.
        assert_eq!(walls(&[a, b], b, (1600, 1000)), [true, true, true, true]);
    }
}
