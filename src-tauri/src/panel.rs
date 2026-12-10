//! Menu bar summary panel: a small borderless window under the tray icon, shown on left click.
//! It is focusable so that losing focus (a click elsewhere) closes it. Opening and closing never
//! touch counting, the main window or the app's lifetime.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::tray::TrayIcon;
use tauri::{AppHandle, Emitter, Manager, Position, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::placement::{self, Area, Display};

pub const LABEL: &str = "panel";
/// Same size as the milestone toast.
pub const SIZE_PT: (f64, f64) = crate::toast::SIZE_PT;
/// A click on the tray icon that lands right after the panel lost focus is the click that closed it.
const REOPEN_GUARD: Duration = Duration::from_millis(300);

#[derive(Default)]
pub struct PanelState {
    hidden_by_focus_loss: Mutex<Option<Instant>>,
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("panel.html".into()))
        .title("Keyduck")
        .inner_size(SIZE_PT.0, SIZE_PT.1)
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .transparent(true)
        // Windows draws a native shadow as a grey frame around the transparent rectangle.
        .shadow(cfg!(target_os = "macos"))
        .visible(false)
        .build()?;
    #[cfg(target_os = "macos")]
    crate::native::float_over_fullscreen(&window);
    #[cfg(not(target_os = "macos"))]
    let _ = window;
    Ok(())
}

/// Called on a focus change. Only the panel's own focus loss closes it.
pub fn on_focus_lost(app: &AppHandle) {
    let Some(window) = app.get_webview_window(LABEL) else {
        return;
    };
    if window.is_visible().unwrap_or(false) {
        let _ = window.hide();
        if let Some(state) = app.try_state::<PanelState>() {
            *state.hidden_by_focus_loss.lock().unwrap() = Some(Instant::now());
        }
    }
}

/// Left click on the tray icon: open under the icon, or close if it is open or just closed by this click.
pub fn on_tray_click(app: &AppHandle, icon: Area) {
    let Some(window) = app.get_webview_window(LABEL) else {
        return;
    };
    let just_closed = app.try_state::<PanelState>().is_some_and(|s| {
        s.hidden_by_focus_loss
            .lock()
            .unwrap()
            .is_some_and(|t| t.elapsed() < REOPEN_GUARD)
    });
    if window.is_visible().unwrap_or(false) || just_closed {
        hide(app);
        return;
    }
    if let Err(e) = open(app, &window, icon) {
        eprintln!("panel could not open: {e}");
    }
}

fn open(app: &AppHandle, window: &WebviewWindow, icon: Area) -> Result<(), String> {
    let (displays, cursor) = desktop(app)?;
    let (x, y) = placement::tray_panel_origin(&displays, cursor, icon, SIZE_PT).ok_or("no display found")?;
    move_to(window, x, y)?;
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    app.emit_to(LABEL, "panel-shown", ()).map_err(|e| e.to_string())
}

pub fn hide(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.hide();
    }
}

/// Displays (primary first) and the pointer, both in desktop units. macOS has one global space
/// in points; tao's "physical" values there are points times a per-call scale, so undo that.
pub fn desktop(app: &AppHandle) -> Result<(Vec<Display>, (i32, i32)), String> {
    let mac = cfg!(target_os = "macos");
    let primary = app
        .primary_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("no display found")?;
    let mut monitors = app.available_monitors().map_err(|e| e.to_string())?;
    monitors.sort_by_key(|m| m.position() != primary.position());
    let displays = monitors
        .iter()
        .map(|m| {
            let scale = m.scale_factor();
            let unit = if mac { scale } else { 1.0 };
            let area = |x: i32, y: i32, w: u32, h: u32| {
                let u = |v: f64| (v / unit).round() as i32;
                Area {
                    x: u(x as f64),
                    y: u(y as f64),
                    w: u(w as f64),
                    h: u(h as f64),
                }
            };
            let (p, s, work) = (m.position(), m.size(), m.work_area());
            Display {
                bounds: area(p.x, p.y, s.width, s.height),
                work: area(work.position.x, work.position.y, work.size.width, work.size.height),
                per_pt: if mac { 1.0 } else { scale },
                tray_scale: unit,
            }
        })
        .collect();
    let cursor = app.cursor_position().map_err(|e| e.to_string())?;
    let unit = if mac { primary.scale_factor() } else { 1.0 };
    Ok((
        displays,
        ((cursor.x / unit).floor() as i32, (cursor.y / unit).floor() as i32),
    ))
}

/// Moves a window in desktop units. A physical position on macOS would be divided by the scale
/// of the display the window was last on.
pub fn move_to(window: &WebviewWindow, x: i32, y: i32) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let position = tauri::LogicalPosition::new(x, y);
    #[cfg(not(target_os = "macos"))]
    let position = tauri::PhysicalPosition::new(x, y);
    window.set_position(position).map_err(|e| e.to_string())
}

/// The icon rectangle in physical pixels, from a tray click event.
pub fn icon_rect(tray: &TrayIcon, position: Position, size: tauri::Size) -> Area {
    let app = tray.app_handle();
    let scale = app.primary_monitor().ok().flatten().map_or(1.0, |m| m.scale_factor());
    let p = position.to_physical::<i32>(scale);
    let s = size.to_physical::<u32>(scale);
    Area {
        x: p.x,
        y: p.y,
        w: s.width as i32,
        h: s.height as i32,
    }
}
