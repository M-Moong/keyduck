//! Menu bar summary panel: a small borderless window under the tray icon, shown on left click.
//! It is focusable so that losing focus (a click elsewhere) closes it. Opening and closing never
//! touch counting, the main window or the app's lifetime.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::tray::TrayIcon;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, Position, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::placement::{self, Area};

pub const LABEL: &str = "panel";
pub const SIZE_PT: (f64, f64) = (320.0, 420.0);
/// A click on the tray icon that lands right after the panel lost focus is the click that closed it.
const REOPEN_GUARD: Duration = Duration::from_millis(300);

#[derive(Default)]
pub struct PanelState {
    hidden_by_focus_loss: Mutex<Option<Instant>>,
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("panel.html".into()))
        .title("Desktrace")
        .inner_size(SIZE_PT.0, SIZE_PT.1)
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .transparent(true)
        .shadow(true)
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
    let Some(window) = app.get_webview_window(LABEL) else { return };
    if window.is_visible().unwrap_or(false) {
        let _ = window.hide();
        if let Some(state) = app.try_state::<PanelState>() {
            *state.hidden_by_focus_loss.lock().unwrap() = Some(Instant::now());
        }
    }
}

/// Left click on the tray icon: open under the icon, or close if it is open or just closed by this click.
pub fn on_tray_click(app: &AppHandle, icon: Area) {
    let Some(window) = app.get_webview_window(LABEL) else { return };
    let just_closed = app
        .try_state::<PanelState>()
        .map_or(false, |s| s.hidden_by_focus_loss.lock().unwrap().map_or(false, |t| t.elapsed() < REOPEN_GUARD));
    if window.is_visible().unwrap_or(false) || just_closed {
        hide(app);
        return;
    }
    if let Err(e) = open(app, &window, icon) {
        eprintln!("panel could not open: {e}");
    }
}

fn open(app: &AppHandle, window: &WebviewWindow, icon: Area) -> Result<(), String> {
    let centre = (icon.x + icon.w / 2, icon.y + icon.h / 2);
    let monitor = app
        .monitor_from_point(centre.0 as f64, centre.1 as f64)
        .map_err(|e| e.to_string())?
        .or_else(|| app.primary_monitor().ok().flatten())
        .ok_or("no display found")?;
    let work = monitor.work_area();
    let area = Area { x: work.position.x, y: work.position.y, w: work.size.width as i32, h: work.size.height as i32 };
    let (x, y) = placement::panel_origin(icon, SIZE_PT, monitor.scale_factor(), area);
    window.set_position(PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    app.emit_to(LABEL, "panel-shown", ()).map_err(|e| e.to_string())
}

pub fn hide(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.hide();
    }
}

/// The icon rectangle in physical pixels, from a tray click event.
pub fn icon_rect(tray: &TrayIcon, position: Position, size: tauri::Size) -> Area {
    let app = tray.app_handle();
    let scale = app.primary_monitor().ok().flatten().map_or(1.0, |m| m.scale_factor());
    let p = position.to_physical::<i32>(scale);
    let s = size.to_physical::<u32>(scale);
    Area { x: p.x, y: p.y, w: s.width as i32, h: s.height as i32 }
}
