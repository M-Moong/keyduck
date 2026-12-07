//! In-app milestone toast: a small borderless window at the top right of the display under the
//! pointer. It is never focusable, so it never takes the keyboard from the app the user is typing in.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

use crate::placement::{self, Area};

pub const LABEL: &str = "toast";
pub const SIZE_PT: (f64, f64) = (340.0, 96.0);
const HOLD: Duration = Duration::from_secs(5);

/// Bumped on every show, so an older hide timer cannot hide a newer toast early.
#[derive(Default)]
pub struct Generation(AtomicU64);

#[derive(Clone, Serialize)]
struct Payload {
    keys: u64,
    test: bool,
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("toast.html".into()))
        .title("Desktrace")
        .inner_size(SIZE_PT.0, SIZE_PT.1)
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .focusable(false)
        .transparent(true)
        // The card draws its own shadow; a native one would frame the transparent rectangle.
        .shadow(false)
        .visible(false)
        .build()?;
    #[cfg(target_os = "macos")]
    crate::native::float_over_fullscreen(&window);
    #[cfg(not(target_os = "macos"))]
    let _ = window;
    Ok(())
}

/// Shows the toast on the display under the pointer and hides it after 5 s.
pub fn show(app: &AppHandle, keys: u64, test: bool) -> Result<(), String> {
    let window = app.get_webview_window(LABEL).ok_or("toast window is missing")?;
    let cursor = app.cursor_position().map_err(|e| e.to_string())?;
    let monitor = app
        .monitor_from_point(cursor.x, cursor.y)
        .map_err(|e| e.to_string())?
        .or_else(|| app.primary_monitor().ok().flatten())
        .ok_or("no display found")?;
    let work = monitor.work_area();
    let area = Area { x: work.position.x, y: work.position.y, w: work.size.width as i32, h: work.size.height as i32 };
    let (x, y) = placement::top_right_origin(SIZE_PT, monitor.scale_factor(), area);
    window.set_position(PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    window.show().map_err(|e| e.to_string())?;
    app.emit_to(LABEL, "toast-show", Payload { keys, test }).map_err(|e| e.to_string())?;

    let gen = app.state::<Generation>().0.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(HOLD);
        if app.state::<Generation>().0.load(Ordering::SeqCst) == gen {
            hide(&app);
        }
    });
    Ok(())
}

pub fn hide(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.hide();
    }
}
