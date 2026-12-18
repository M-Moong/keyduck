//! The settings panel on the right side of the main window: the window grows to the right by the panel's width.
//! Where the work area of its display has no room, the whole window moves left by what is missing, smoothly. What
//! is still missing after that (a small screen) is covered by the panel. Closing takes the same way back.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{ipc::Channel, AppHandle, Manager, PhysicalPosition, PhysicalSize, State};

use crate::placement::{self, Area};

const MIN_WIDTH: f64 = 800.0; // tauri.conf.json
const FRAMES: u32 = 14;
const FRAME: Duration = Duration::from_millis(16);

/// How far the window is moved left and made wider by the panel right now, in physical pixels.
#[derive(Default)]
pub struct Drawer {
    grown: Mutex<(f64, f64)>,
    /// Bumped by every call, so that an older glide stops where a newer one takes over.
    call: AtomicU64,
}

fn ease(t: f64) -> f64 {
    1.0 - (1.0 - t).powi(3)
}

/// `open` with the panel's width in CSS pixels; returns when the window has arrived.
/// `started` is told, before the window moves, how many CSS pixels of an open panel will lie over the dashboard.
#[tauri::command]
pub async fn set_side_panel(
    app: AppHandle,
    drawer: State<'_, Drawer>,
    open: bool,
    width: f64,
    started: Channel<f64>,
) -> Result<(), String> {
    let call = drawer.call.fetch_add(1, Ordering::SeqCst) + 1;
    let window = app.get_webview_window("main").ok_or("the window is missing")?;
    // A window that fills its screen is left alone: the panel covers part of the dashboard.
    if window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
        let _ = started.send(width);
        std::thread::sleep(FRAME * FRAMES); // the panel slides over meanwhile
        return Ok(());
    }
    // Read together with `grown`, so that an older glide cannot step between the reads.
    let (from, size, grown) = {
        let grown = drawer.grown.lock().unwrap();
        let from = window.outer_position().map_err(|e| e.to_string())?;
        (from, window.inner_size().map_err(|e| e.to_string())?, *grown)
    };
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    // Where the window would be without the panel. A window the user made narrower meanwhile is not shrunk below
    // the smallest one.
    let base_w = placement::without_panel(size.width as f64, grown.1, MIN_WIDTH * scale);
    let grown = (grown.0, size.width as f64 - base_w);
    let base = (from.x as f64 + grown.0, base_w);
    let to = if open {
        let monitor = window
            .current_monitor()
            .map_err(|e| e.to_string())?
            .ok_or("no display found")?;
        let work = monitor.work_area();
        let work = Area {
            x: work.position.x,
            y: work.position.y,
            w: work.size.width as i32,
            h: work.size.height as i32,
        };
        let outer = window.outer_size().map_err(|e| e.to_string())?;
        let frame = outer.width as f64 - size.width as f64;
        let win = Area {
            x: base.0.round() as i32,
            y: from.y,
            w: (base.1 + frame).round() as i32,
            h: outer.height as i32,
        };
        let need = (width * scale).round() as i32;
        let (shift, added) = placement::widen_window(work, win, need);
        (shift as f64, added as f64)
    } else {
        (0.0, 0.0)
    };
    let _ = started.send((width - to.1 / scale).max(0.0));
    std::thread::sleep(FRAME); // the page puts the panel in place before the first step

    // macOS rounds a window to whole points: set only those, or what is read back is off and the window creeps.
    let step = if cfg!(target_os = "macos") { scale } else { 1.0 };
    let snap = |v: f64| (v / step).round() * step;
    for frame in 1..=FRAMES {
        let mut applied = drawer.grown.lock().unwrap();
        if drawer.call.load(Ordering::SeqCst) != call {
            return Ok(());
        }
        let e = ease(frame as f64 / FRAMES as f64);
        let now = (
            snap(grown.0 + (to.0 - grown.0) * e),
            snap(grown.1 + (to.1 - grown.1) * e),
        );
        let _ = window.set_size(PhysicalSize::new((base.1 + now.1).round() as u32, size.height));
        let _ = window.set_position(PhysicalPosition::new((base.0 - now.0).round() as i32, from.y));
        *applied = now;
        drop(applied);
        std::thread::sleep(FRAME);
    }
    Ok(())
}
