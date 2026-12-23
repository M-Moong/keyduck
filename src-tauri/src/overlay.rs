//! The character over the desktop: a see-through window that never takes the keyboard. This file decides
//! where it is and whether it shows; the page (src/overlay.ts) draws it and says where the pointer hits it.
//! The character is on both windows when both are up; the state (marks, blows, treatment) is the holder's: the
//! dashboard's while that can be seen, this one otherwise.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use rusqlite::Connection;
use serde::Serialize;
use tauri::{AppHandle, Emitter, LogicalSize, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::placement::{Area, Display};
use crate::{db, on_screen, panel, AppState};

pub const LABEL: &str = "overlay";
/// The size on screen, in percent of the largest one (350 pt square at 100), in steps of one.
pub const PERCENTS: std::ops::RangeInclusive<u32> = 10..=100;
pub const USUAL: u32 = 50;
const LARGEST_PT: f64 = 350.0;

/// What is saved, as a percent (`now`) or as an earlier version saved it (`before`: one of five names, or a percent
/// of 190 pt from 60 to 180), moved to the percent of the same size on screen.
pub fn percent_saved(now: Option<String>, before: Option<String>) -> u32 {
    if let Some(p) = now.and_then(|v| v.parse().ok()).filter(|p| PERCENTS.contains(p)) {
        return p;
    }
    let pt = match before.as_deref() {
        Some("xsmall") => 105.0,
        Some("small") => 140.0,
        Some("medium") => 190.0,
        Some("large") => 260.0,
        Some("xlarge") => LARGEST_PT,
        Some(v) => match v.parse::<f64>() {
            Ok(p) if (60.0..=180.0).contains(&p) => 1.9 * p,
            _ => return USUAL,
        },
        None => return USUAL,
    };
    ((pt / LARGEST_PT * 100.0).round() as u32).clamp(*PERCENTS.start(), *PERCENTS.end())
}
/// Room around the character for the bubble above or below it and the kit beside it, in points.
const BUBBLE: f64 = 90.0;
const SIDE: f64 = 60.0;
const MIN_WIDTH: f64 = 440.0;
/// The right click menu (about 220 x 290) must fit in the part of the window that is on screen, which at a corner
/// reaches only half the window and the character's reach beyond its middle.
const MIN_HEIGHT: f64 = 600.0;
/// How far the drawn character reaches from its middle, in box sides: left, right, top, bottom. This much of it
/// stays on screen; the rest of its box is empty and may hang over the edge.
const REACH: [f64; 4] = [0.42, 0.42, 0.45, 0.44];
/// While it is down or being treated: the drip, the tub and the doctor's desk spread wider. It is shown moved in
/// by this, and goes back after.
const RESTING: [f64; 4] = [0.57, 0.57, 0.6, 0.5];
/// From the corner of the work area, the first time.
const MARGIN: f64 = 16.0;

/// A sleep overshoots by some 4 ms: this moves the window at least once in each frame of a 60 Hz screen.
const DRAGGING: Duration = Duration::from_millis(8);
/// The pointer is over the window: what it hits decides where clicks go.
const WATCHING: Duration = Duration::from_millis(40);
/// The pointer is elsewhere: only its arrival and the dashboard's coming and going are waited for.
const AWAY: Duration = Duration::from_millis(100);
const HIDDEN: Duration = Duration::from_millis(150);
const DISPLAYS_EVERY: Duration = Duration::from_secs(1);
/// How often the window in front is found, for the character to look at.
const FRONT_EVERY: Duration = Duration::from_millis(500);

/// Side of the square the character is framed in, in points.
fn box_pt(percent: u32) -> f64 {
    LARGEST_PT * f64::from(percent) / 100.0
}

fn window_pt(size: u32) -> (f64, f64) {
    let side = box_pt(size);
    (
        (side + 2.0 * SIDE).max(MIN_WIDTH),
        (side + 2.0 * BUBBLE).max(MIN_HEIGHT),
    )
}

/// Where the window goes: the middle it is on (`shown`), its size in points and its top left corner.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Placed {
    /// The character's place, kept whole on screen; what is remembered.
    kept: (i32, i32),
    shown: (i32, i32),
    window: (f64, f64),
    origin: (i32, i32),
}

/// The window around the character at `wanted`. While the menu is open (`menu`) the window is the frame of the
/// largest size and, once it has been placed (`held`), stays on the middle it had: the menu is drawn from that middle,
/// so it does not move whatever the size bar does. The character may then reach past the edge until the menu closes.
fn place(
    displays: &[Display],
    wanted: (i32, i32),
    size: u32,
    resting: bool,
    menu: bool,
    held: Option<(i32, i32)>,
) -> Option<Placed> {
    let side = box_pt(size);
    let (kept, shown) = match held.filter(|_| menu) {
        Some(held) => (wanted, held),
        None => {
            let kept = keep_inside(displays, wanted, side, REACH)?;
            // Moved in while resting, without moving the place it was left at.
            let shown = if resting {
                keep_inside(displays, kept, side, RESTING)?
            } else {
                kept
            };
            (kept, shown)
        }
    };
    let display = nearest(displays, shown)?;
    let window = window_pt(if menu { *PERCENTS.end() } else { size });
    let origin = (
        shown.0 - (window.0 * display.per_pt / 2.0).round() as i32,
        shown.1 - (window.1 * display.per_pt / 2.0).round() as i32,
    );
    Some(Placed {
        kept,
        shown,
        window,
        origin,
    })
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
    size: u32,
    holder: &'static str,
    room: Option<Room>,
    drag: bool,
    resting: bool,
    /// The right click menu is open: the window is held (`place`).
    menu: bool,
    /// The dashboard's page is drawing: not when other windows cover it, though it is still on screen then.
    seen: bool,
}

pub struct Overlay(Mutex<Inner>);

impl Overlay {
    pub fn new(enabled: bool, size: u32) -> Self {
        Overlay(Mutex::new(Inner {
            enabled,
            size,
            holder: "main",
            room: None,
            drag: false,
            resting: false,
            menu: false,
            seen: true,
        }))
    }

    pub fn enabled(&self) -> bool {
        self.0.lock().unwrap().enabled
    }

    pub fn set(&self, enabled: bool, size: u32) {
        let mut inner = self.0.lock().unwrap();
        inner.enabled = enabled;
        inner.size = size;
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

/// The pointer is over something the menu lets you press, or off it.
#[tauri::command]
pub fn overlay_hand(window: WebviewWindow, on: bool) {
    #[cfg(target_os = "macos")]
    let _ = window.run_on_main_thread(move || crate::native::pointing_hand(on));
    #[cfg(not(target_os = "macos"))]
    let _ = (window, on);
}

/// The dashboard's page is shown or covered up.
#[tauri::command]
pub fn overlay_seen(overlay: State<'_, Overlay>, on: bool) {
    overlay.0.lock().unwrap().seen = on;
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

/// The right click menu is open or closed. While it is open the window keeps its size and place, so that the menu
/// does not move when the size bar changes the character.
#[tauri::command]
pub fn overlay_menu(overlay: State<'_, Overlay>, on: bool) {
    overlay.0.lock().unwrap().menu = on;
}

/// "Open settings" in the character's menu, which the page draws itself.
#[tauri::command]
pub fn overlay_settings(app: AppHandle) {
    crate::show_main(&app, Some("overlay-settings"));
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let (w, h) = window_pt(USUAL);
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

/// From the character's middle to the middle of `window`, in points.
fn toward(window: Area, centre: (i32, i32), per_pt: f64) -> (f64, f64) {
    (
        (f64::from(window.x + window.w / 2 - centre.0) / per_pt).round(),
        (f64::from(window.y + window.h / 2 - centre.1) / per_pt).round(),
    )
}

/// Smaller than this is a tool tip or a helper, not what is being worked in.
const SMALLEST: i32 = 100;

/// The window of another app that is in front, in desktop units. Only its place and size are read: no title, content
/// or app name, so no permission is asked for (macOS asks for screen recording only for names and pictures).
#[cfg(target_os = "macos")]
fn front_window() -> Option<Area> {
    use core_foundation::base::{CFType, TCFType};
    use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
    use core_foundation::number::CFNumber;
    use core_foundation::string::{CFString, CFStringRef};
    use core_graphics::geometry::CGRect;
    use core_graphics::window as cg;

    objc2::rc::autoreleasepool(|_| {
        // From the front to the back.
        let all = cg::copy_window_info(
            cg::kCGWindowListOptionOnScreenOnly | cg::kCGWindowListExcludeDesktopElements,
            cg::kCGNullWindowID,
        )?;
        let own = f64::from(std::process::id());
        all.iter().find_map(|item| {
            // Each item of this list is a dictionary with the keys CoreGraphics names.
            let window: CFDictionary<CFString, CFType> =
                unsafe { TCFType::wrap_under_get_rule(*item as CFDictionaryRef) };
            let value = |key: CFStringRef| {
                let key = unsafe { CFString::wrap_under_get_rule(key) };
                window.find(&key).map(|v| v.clone())
            };
            let number = |key| value(key)?.downcast::<CFNumber>()?.to_f64();
            // Layer 0 is where ordinary windows are: not the menu bar, the Dock or what floats over them.
            let (layer, pid, alpha) = unsafe {
                (
                    number(cg::kCGWindowLayer)?,
                    number(cg::kCGWindowOwnerPID)?,
                    number(cg::kCGWindowAlpha)?,
                )
            };
            if layer != 0.0 || pid == own || alpha <= 0.0 {
                return None;
            }
            let bounds = unsafe { value(cg::kCGWindowBounds) }?.downcast::<CFDictionary>()?;
            let r = CGRect::from_dict_representation(&bounds)?;
            let area = Area {
                x: r.origin.x as i32,
                y: r.origin.y as i32,
                w: r.size.width as i32,
                h: r.size.height as i32,
            };
            (area.w >= SMALLEST && area.h >= SMALLEST).then_some(area)
        })
    })
}

/// The desktop, the taskbar, the Start menu, search and Task View.
#[cfg(target_os = "windows")]
const SHELL: [&str; 7] = [
    "Progman",
    "WorkerW",
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    "Windows.UI.Core.CoreWindow",
    "XamlExplorerHostIslandWindow",
    "MultitaskingViewFrame",
];

#[cfg(target_os = "windows")]
fn is_shell(window: windows_sys::Win32::Foundation::HWND) -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::GetClassNameW;

    let mut class = [0u16; 32];
    // Writes at most the length it is given.
    let len = unsafe { GetClassNameW(window, class.as_mut_ptr(), class.len() as i32) }.max(0) as usize;
    SHELL.contains(&String::from_utf16_lossy(&class[..len]).as_str())
}

#[cfg(target_os = "windows")]
fn front_window() -> Option<Area> {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId, IsIconic,
    };

    // Plain Win32 reads into locals.
    unsafe {
        let front = GetForegroundWindow();
        if front.is_null() || IsIconic(front) != 0 || is_shell(front) {
            return None;
        }
        let mut pid = 0;
        GetWindowThreadProcessId(front, &mut pid);
        let mut r: RECT = std::mem::zeroed();
        if pid == std::process::id() || GetWindowRect(front, &mut r) == 0 {
            return None;
        }
        let area = Area {
            x: r.left,
            y: r.top,
            w: r.right - r.left,
            h: r.bottom - r.top,
        };
        (area.w >= SMALLEST && area.h >= SMALLEST).then_some(area)
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn front_window() -> Option<Area> {
    None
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
        GetForegroundWindow, GetWindowLongPtrW, GetWindowRect, IsZoomed, GWL_STYLE, WS_CAPTION,
    };

    // Plain Win32 reads into local structs of the stated sizes.
    unsafe {
        let front = GetForegroundWindow();
        if front.is_null() {
            return false;
        }
        // The desktop itself covers the screen too, and so do the Start menu, search and Task View.
        if is_shell(front) {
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
    /// What the window was last set to: centre and the size of its frame.
    placed: Option<((i32, i32), (f64, f64))>,
    /// The middle the window is held on while the menu is open.
    held: Option<(i32, i32)>,
    shown: bool,
    pointer: Option<(f64, f64)>,
    /// When the window in front was last found.
    looked: Option<Instant>,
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
    let (enabled, size, drag, resting, menu, seen) = {
        let inner = overlay.0.lock().unwrap();
        (
            inner.enabled,
            inner.size,
            inner.drag,
            inner.resting,
            inner.menu,
            inner.seen,
        )
    };
    let holder = if enabled && !(seen && on_screen(app, "main")) {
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
            at.centre = saved.or(at.centre).or_else(|| first_place(&displays, box_pt(size)));
            // Kept even if never dragged, so that these displays coming back bring the character back.
            if saved.is_none() {
                if let Some(start) = at.centre.and_then(|c| keep_inside(&displays, c, box_pt(size), REACH)) {
                    save_place(app, &signature, start);
                }
            }
            at.signature = signature;
            at.placed = None;
            at.held = None;
        }
        at.displays = displays;
        at.read = Some(Instant::now());
    }

    let visible = enabled && !at.centre.is_some_and(covered_by_fullscreen);
    if !visible {
        if std::mem::take(&mut at.shown) {
            os::hide(&window).map_err(|e| e.to_string())?;
            overlay.0.lock().unwrap().drag = false;
            overlay.0.lock().unwrap().menu = false;
            at.grab = None;
            at.held = None;
            // The page closes a menu that was left open.
            at.pointer = None;
            let _ = app.emit_to(LABEL, "overlay-cursor", None::<(f64, f64)>);
        }
        return Ok(HIDDEN);
    }

    let side = box_pt(size);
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
    let Placed {
        kept,
        shown: centre,
        window: (w, h),
        origin,
    } = place(&at.displays, wanted, size, resting, menu, at.held).ok_or("no display found")?;
    at.centre = Some(kept);
    at.held = menu.then_some(centre);
    // Let go: the place is kept.
    if !drag && at.grab.take().is_some() {
        save_place(app, &at.signature, kept);
    }

    let display = nearest(&at.displays, centre).ok_or("no display found")?;
    if at.placed != Some((centre, (w, h))) {
        // Both in one turn of the main thread, so that no frame shows the new size at the old corner.
        let target = window.clone();
        window
            .run_on_main_thread(move || {
                let moved = target
                    .set_size(LogicalSize::new(w, h))
                    .map_err(|e| e.to_string())
                    .and_then(|()| panel::move_to(&target, origin.0, origin.1));
                if let Err(e) = moved {
                    eprintln!("overlay: {e}");
                }
            })
            .map_err(|e| e.to_string())?;
        at.placed = Some((centre, (w, h)));
    }
    let room = room(&at.displays, display, centre, side);
    if overlay.0.lock().unwrap().room.replace(room) != Some(room) {
        let _ = app.emit_to(LABEL, "overlay-room", room);
    }
    if !at.shown {
        os::show(&window).map_err(|e| e.to_string())?;
        at.shown = true;
    }
    // Told each time, changed or not: a page that has just loaded needs it too.
    if at.looked.is_none_or(|t| t.elapsed() >= FRONT_EVERY) {
        at.looked = Some(Instant::now());
        let to = front_window().map(|w| toward(w, centre, display.per_pt));
        let _ = app.emit_to(LABEL, "overlay-front", to);
    }

    let local = (
        (cursor.0 - origin.0) as f64 / display.per_pt,
        (cursor.1 - origin.1) as f64 / display.per_pt,
    );
    let pointer = (local.0 >= 0.0 && local.0 < w && local.1 >= 0.0 && local.1 < h).then_some(local);
    if pointer.is_none() {
        // The page closes the menu then; this keeps the window from staying held if it does not (a page that
        // reloaded with the menu open never says so, and the pointer may already be outside).
        overlay.0.lock().unwrap().menu = false;
    }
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

    #[test]
    fn saved_sizes_become_percents_of_the_same_size() {
        let before = |v: &str| percent_saved(None, Some(v.into()));
        assert_eq!(percent_saved(None, None), 50);
        assert_eq!(
            ["xsmall", "small", "medium", "large", "xlarge"].map(before),
            [30, 40, 54, 74, 100]
        );
        assert_eq!((before("60"), before("100"), before("180")), (33, 54, 98));
        assert_eq!((before("500"), before("junk")), (50, 50));
        assert_eq!(percent_saved(Some("17".into()), Some("xlarge".into())), 17);
        assert_eq!(percent_saved(Some("0".into()), Some("xlarge".into())), 100);
    }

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
    fn the_window_in_front_is_told_from_the_character_in_points() {
        let window = |x, y| Area { x, y, w: 800, h: 600 };
        // On a second display left of and above the main one.
        assert_eq!(toward(window(-1920, -300), (1400, 900), 1.0), (-2920.0, -900.0));
        // Windows at 150 %: pixels become points.
        assert_eq!(toward(window(1920, 0), (1800, 900), 1.5), (347.0, -400.0));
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

    /// A Windows display in pixels at 150 %, 48 px taskbar.
    fn win(x: i32, y: i32, w: i32, h: i32) -> Display {
        Display {
            bounds: Area { x, y, w, h },
            work: Area { x, y, w, h: h - 48 },
            per_pt: 1.5,
            tray_scale: 1.0,
        }
    }

    /// The window's middle on the desktop: the menu is drawn from it, so it is where the menu is.
    fn middle(p: &Placed, d: &[Display]) -> (f64, f64) {
        let per_pt = nearest(d, p.shown).unwrap().per_pt;
        (
            p.origin.0 as f64 + p.window.0 * per_pt / 2.0,
            p.origin.1 as f64 + p.window.1 * per_pt / 2.0,
        )
    }

    /// The character at the middle, the four edges and the four corners of each work area.
    fn spots(displays: &[Display]) -> Vec<(i32, i32)> {
        displays
            .iter()
            .flat_map(|d| {
                let Area { x, y, w, h } = d.work;
                let (xs, ys) = ([x, x + w / 2, x + w], [y, y + h / 2, y + h]);
                xs.into_iter()
                    .flat_map(move |px| ys.into_iter().map(move |py| (px, py)))
            })
            .collect()
    }

    #[test]
    fn the_menu_does_not_move_while_the_size_bar_runs_from_smallest_to_largest_and_back() {
        let layouts = [
            vec![mac(0, 0, 1512, 982)],
            vec![mac(0, 0, 1512, 982), mac(1512, 0, 3008, 1692)],
            vec![win(0, 0, 1920, 1080), win(1920, 0, 3840, 2160)],
        ];
        let sizes = (10..=100).step_by(1).chain((10..100).rev());
        for displays in &layouts {
            for resting in [false, true] {
                for at in spots(displays) {
                    let small = *PERCENTS.start();
                    // The menu opens: the character is kept whole at the smallest size, and the window is held there.
                    let kept = keep_inside(displays, at, box_pt(small), REACH).unwrap();
                    let open = place(displays, kept, small, resting, true, None).unwrap();
                    let (frame, middle_at) = (open.window, middle(&open, displays));
                    assert_eq!(frame, window_pt(*PERCENTS.end()));
                    for size in sizes.clone() {
                        let p = place(displays, kept, size, resting, true, Some(open.shown)).unwrap();
                        assert_eq!(
                            (p.window, middle(&p, displays), p.origin),
                            (frame, middle_at, open.origin)
                        );
                        // The place that is remembered does not change either.
                        assert_eq!(p.kept, kept);
                    }
                }
            }
        }
    }

    #[test]
    fn without_the_hold_the_window_follows_the_size_at_an_edge() {
        let displays = [mac(0, 0, 1512, 982)];
        let corner = (1512, 982);
        let at = |size| {
            let kept = keep_inside(&displays, corner, box_pt(size), REACH).unwrap();
            middle(&place(&displays, kept, size, false, false, None).unwrap(), &displays)
        };
        assert_ne!(at(10), at(100));
    }

    #[test]
    fn closing_the_menu_fits_the_window_to_the_size_and_keeps_the_character_whole() {
        let displays = [mac(0, 0, 1512, 982)];
        let open = place(&displays, (1500, 970), 100, false, true, Some((1479, 940))).unwrap();
        assert_eq!((open.shown, open.kept), ((1479, 940), (1500, 970)));
        let closed = place(&displays, open.kept, 100, false, false, None).unwrap();
        assert_eq!(closed.window, window_pt(100));
        assert_eq!(
            Some(closed.shown),
            keep_inside(&displays, (1500, 970), box_pt(100), REACH)
        );
        assert_ne!(closed.shown, open.shown);
    }
}
