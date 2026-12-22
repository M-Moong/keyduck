//! The few native window calls Tauri does not expose. Public AppKit API only, except `follow_display`.

/// WebKit draws pages at about 60 frames a second even on a 120 Hz screen; this lets the page follow the screen.
/// The switch is not public API: where WebKit no longer has it, nothing happens and the page stays at 60.
#[cfg(target_os = "macos")]
pub fn follow_display(window: &tauri::WebviewWindow) {
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use objc2::{msg_send, sel};
    use objc2_foundation::{NSArray, NSString};

    let _ = window.with_webview(|webview| unsafe {
        // The pointer is the WKWebView, and this runs on the main thread.
        let view = &*(webview.inner() as *const AnyObject);
        let config: *mut AnyObject = msg_send![view, configuration];
        let preferences: *mut AnyObject = msg_send![config, preferences];
        let Some(class) = AnyClass::get(c"WKPreferences") else {
            return;
        };
        let can: Bool = msg_send![preferences, respondsToSelector: sel!(_setEnabled:forFeature:)];
        if !class.metaclass().responds_to(sel!(_features)) || !can.as_bool() {
            return;
        }
        let features: *mut NSArray<AnyObject> = msg_send![class, _features];
        let Some(features) = features.as_ref() else {
            return;
        };
        for feature in features.iter() {
            let key: *mut NSString = msg_send![&*feature, key];
            if key
                .as_ref()
                .is_some_and(|k| k.to_string() == "PreferPageRenderingUpdatesNear60FPSEnabled")
            {
                let _: () = msg_send![preferences, _setEnabled: false, forFeature: &*feature];
            }
        }
    });
}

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

/// The pointing hand over the right click menu's buttons, or the arrow again. The overlay's page is not told where the
/// pointer is while Keyduck is behind another app (no hover, no cursor of its own), so the page asks for it here.
#[cfg(target_os = "macos")]
pub fn pointing_hand(on: bool) {
    use core_foundation::base::TCFType;
    use core_foundation::boolean::CFBoolean;
    use core_foundation::string::{CFString, CFStringRef};
    use objc2_app_kit::NSCursor;

    extern "C" {
        fn CGSMainConnectionID() -> i32;
        fn CGSSetConnectionProperty(
            connection: i32,
            target: i32,
            key: CFStringRef,
            value: *const std::ffi::c_void,
        ) -> i32;
    }
    // Without this, the app in front owns the cursor and a window of an app behind it cannot change it. Private API
    // (the one that Alfred and Hammerspoon use); if it is gone, the call fails and the cursor stays the arrow.
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| unsafe {
        let id = CGSMainConnectionID();
        CGSSetConnectionProperty(
            id,
            id,
            CFString::new("SetsCursorInBackground").as_concrete_TypeRef(),
            CFBoolean::true_value().as_concrete_TypeRef().cast(),
        );
    });

    if on {
        NSCursor::pointingHandCursor().set();
    } else {
        NSCursor::arrowCursor().set();
    }
}

/// The character over the desktop: on every Space but not over another app's full screen one, out of the window
/// switcher, and a click on it must not bring Keyduck forward, or the keyboard would leave the app being typed in.
#[cfg(target_os = "macos")]
pub fn float_beside_apps(window: &tauri::WebviewWindow) {
    use objc2::runtime::{AnyObject, Bool};
    use objc2::{msg_send, sel};
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};

    let Ok(ptr) = window.ns_window() else {
        return;
    };
    // The pointer is the NSWindow of a window Tauri created on the main thread (setup).
    let ns_window: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
    ns_window.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::Stationary
            | NSWindowCollectionBehavior::IgnoresCycle
            | NSWindowCollectionBehavior::FullScreenNone,
    );
    // Hiding the app (⌘H, "Hide Others") would take the character with it, and it is nowhere else then.
    ns_window.setCanHide(false);
    allow_over_the_top(ns_window);
    // What an NSPanel's non-activating style sets. Not public API: without it, a click activates Keyduck.
    unsafe {
        let object = &*(ptr as *const AnyObject);
        let can: Bool = msg_send![object, respondsToSelector: sel!(_setPreventsActivation:)];
        if can.as_bool() {
            let _: () = msg_send![object, _setPreventsActivation: true];
        }
    }
}

/// macOS pushes a window that reaches over the menu bar down under it. The character's window must reach over the top
/// of the screen for the character to hang from it, so this one window is left where it is put.
#[cfg(target_os = "macos")]
fn allow_over_the_top(window: &objc2_app_kit::NSWindow) {
    use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
    use objc2::{class, ffi, msg_send, sel};
    use objc2_foundation::NSRect;
    use std::sync::atomic::{AtomicPtr, Ordering};

    static FREE: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());

    extern "C-unwind" fn constrain(this: &AnyObject, _: Sel, frame: NSRect, screen: *mut AnyObject) -> NSRect {
        if std::ptr::eq(this, FREE.load(Ordering::Relaxed)) {
            return frame;
        }
        // What AppKit does anyway, for the other windows of tao's class.
        unsafe { msg_send![super(this, class!(NSWindow)), constrainFrameRect: frame, toScreen: screen] }
    }

    let object: &AnyObject = window;
    FREE.store(object as *const AnyObject as *mut AnyObject, Ordering::Relaxed);
    // Added to tao's class: giving this one window a class of its own makes AppKit abort when it is shown.
    // The function has the signature AppKit declares, and the encoding says the same.
    unsafe {
        let class: &AnyClass = msg_send![object, class];
        ffi::class_addMethod(
            class as *const AnyClass as *mut AnyClass,
            sel!(constrainFrameRect:toScreen:),
            std::mem::transmute::<extern "C-unwind" fn(&AnyObject, Sel, NSRect, *mut AnyObject) -> NSRect, Imp>(
                constrain,
            ),
            c"{CGRect={CGPoint=dd}{CGSize=dd}}@:{CGRect={CGPoint=dd}{CGSize=dd}}@".as_ptr(),
        );
    }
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
