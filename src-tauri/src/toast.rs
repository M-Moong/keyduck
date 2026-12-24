//! In-app milestone toast: a small borderless window at the top right of the display under the
//! pointer. It is never focusable, so it never takes the keyboard from the app the user is typing in.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::{panel, placement};

pub const LABEL: &str = "toast";
pub const SIZE_PT: (f64, f64) = (340.0, 96.0);
const HOLD: Duration = Duration::from_secs(5);

/// Bumped on every show, so an older hide timer cannot hide a newer toast early.
#[derive(Default)]
pub struct Generation(AtomicU64);

#[derive(Clone, Serialize)]
struct UpdatePayload {
    version: String,
}

#[derive(Clone, Serialize)]
struct Payload {
    /// The 10,000 step of today's keys just crossed, or 0 for none.
    keys: u64,
    /// The hats that have just opened.
    hats: Vec<&'static str>,
    test: bool,
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("toast.html".into()))
        .title("Keyduck")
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

/// Places the toast at the top right of the display under the pointer and shows it.
fn place(app: &AppHandle) -> Result<(), String> {
    let window = app.get_webview_window(LABEL).ok_or("toast window is missing")?;
    let (displays, cursor) = panel::desktop(app)?;
    let d = placement::display_at(&displays, cursor).ok_or("no display found")?;
    let (x, y) = placement::top_right_origin(SIZE_PT, d.per_pt, d.work);
    panel::move_to(&window, x, y)?;
    window.show().map_err(|e| e.to_string())
}

/// Shows the toast and hides it after 5 s.
pub fn show(app: &AppHandle, keys: u64, hats: Vec<&'static str>, test: bool) -> Result<(), String> {
    place(app)?;
    app.emit_to(LABEL, "toast-show", Payload { keys, hats, test })
        .map_err(|e| e.to_string())?;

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

/// Shows the update offer. It stays until the user installs or closes it, and cancels any pending hide timer.
pub fn show_update(app: &AppHandle, version: &str) -> Result<(), String> {
    place(app)?;
    app.state::<Generation>().0.fetch_add(1, Ordering::SeqCst);
    app.emit_to(
        LABEL,
        "toast-update",
        UpdatePayload {
            version: version.into(),
        },
    )
    .map_err(|e| e.to_string())
}

pub fn hide(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.hide();
    }
}
