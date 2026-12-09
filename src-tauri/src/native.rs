//! The few native window calls Tauri does not expose. Public AppKit API only.

#[cfg(target_os = "macos")]
pub fn float_over_fullscreen(window: &tauri::WebviewWindow) {
    use objc2_app_kit::{NSStatusWindowLevel, NSWindow, NSWindowCollectionBehavior};

    let Ok(ptr) = window.ns_window() else {
        return;
    };
    // The pointer is the NSWindow of a window Tauri created on the main thread (setup).
    let ns_window: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
    ns_window.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Stationary,
    );
    ns_window.setLevel(NSStatusWindowLevel);
}

/// e2e build only: the window is shown (so the page renders and animates) but fully transparent and click-through,
/// above every other window (so none of them counts as covering it and WebKit keeps animating).
#[cfg(all(feature = "e2e", target_os = "macos"))]
pub fn go_dark(window: &tauri::WebviewWindow) {
    use objc2_app_kit::NSWindow;

    let Ok(ptr) = window.ns_window() else {
        return;
    };
    // Same as above: called from setup, on the main thread.
    let ns_window: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
    float_over_fullscreen(window);
    ns_window.setAlphaValue(0.0);
    ns_window.setIgnoresMouseEvents(true);
}
