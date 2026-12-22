//! macOS backend: listen-only CGEventTap. rdev is not used here because its keyboard
//! path calls TIS (keyboard layout) APIs off the main queue, which aborts on recent macOS.
//! Keys are read by macOS virtual keycode, which names a physical position (ANSI layout), so Korean and
//! English input are the same keycode; the current input source says which of the two a letter is counted as.
//! Only a per-key counter is kept; keycodes are never stored or logged.

use std::sync::atomic::{AtomicBool, AtomicU8, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::Duration;

use core_foundation::array::{CFArray, CFArrayRef};
use core_foundation::base::{CFRelease, CFTypeRef, TCFType};
use core_foundation::boolean::{CFBoolean, CFBooleanRef};
use core_foundation::mach_port::CFMachPortRef;
use core_foundation::runloop::{kCFRunLoopCommonModes, kCFRunLoopDefaultMode, CFRunLoop};
use core_foundation::string::{CFString, CFStringRef};
use core_graphics::event::{
    CGEvent, CGEventFlags, CGEventTap, CGEventTapLocation, CGEventTapOptions, CGEventTapPlacement, CGEventType,
    CallbackResult, EventField,
};

use crate::stats::{in_language, scroll_turns, Button, InputEvent, Pending};

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGPreflightListenEventAccess() -> bool;
    fn CGRequestListenEventAccess() -> bool;
    fn CGEventTapEnable(tap: CFMachPortRef, enable: bool);
}

/// kCGScrollWheelEventMomentumPhase (CGEventTypes.h); not exposed by the core-graphics crate.
const SCROLL_MOMENTUM_PHASE: u32 = 123;

pub const PERMISSION_MSG: &str = "Input Monitoring permission is required. Open System Settings > Privacy & Security > Input Monitoring, allow Keyduck, then restart the app.";

// Text Input Sources (HIToolbox/TextInputSources.h). Needs no permission, but only works on the main thread.
#[link(name = "Carbon", kind = "framework")]
extern "C" {
    static kTISNotifySelectedKeyboardInputSourceChanged: CFStringRef;
    static kTISPropertyInputSourceID: CFStringRef;
    static kTISPropertyInputSourceLanguages: CFStringRef;
    static kTISPropertyInputSourceIsASCIICapable: CFStringRef;
    fn IsSecureEventInputEnabled() -> u8;
    fn TISCopyCurrentKeyboardInputSource() -> CFTypeRef;
    fn TISGetInputSourceProperty(source: CFTypeRef, key: CFStringRef) -> CFTypeRef;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFNotificationCenterGetDistributedCenter() -> CFTypeRef;
    fn CFNotificationCenterAddObserver(
        center: CFTypeRef,
        observer: CFTypeRef,
        callback: extern "C" fn(CFTypeRef, CFTypeRef, CFStringRef, CFTypeRef, CFTypeRef),
        name: CFStringRef,
        object: CFTypeRef,
        suspension_behavior: isize,
    );
}

/// The current input language, kept ready so the tap callback never asks the system: 0 unknown, 1 English, 2 Korean.
static LANGUAGE: AtomicU8 = AtomicU8::new(0);

/// `Some(true)` for Hangul, `Some(false)` for Latin letters, `None` when neither can be told.
fn korean(id: &str, language: &str, ascii: bool) -> Option<bool> {
    if language == "ko" && !ascii {
        // Letters are shown by their two-set (dubeolsik) places, so other Korean layouts stay unknown.
        let id = id.to_ascii_lowercase();
        (id.contains("2set") || id.ends_with("han2")).then_some(true)
    } else {
        ascii.then_some(false)
    }
}

/// Main thread only.
fn read_input_source() {
    let language = unsafe {
        let source = TISCopyCurrentKeyboardInputSource();
        if source.is_null() {
            None
        } else {
            let property = |key| TISGetInputSourceProperty(source, key);
            let id = property(kTISPropertyInputSourceID);
            let languages = property(kTISPropertyInputSourceLanguages);
            let ascii = property(kTISPropertyInputSourceIsASCIICapable);
            let id = (!id.is_null()).then(|| CFString::wrap_under_get_rule(id as CFStringRef).to_string());
            let first = (!languages.is_null())
                .then(|| CFArray::<CFString>::wrap_under_get_rule(languages as CFArrayRef))
                .and_then(|a| a.get(0).map(|s| s.to_string()));
            let result = korean(
                id.as_deref().unwrap_or(""),
                first.as_deref().unwrap_or(""),
                !ascii.is_null() && bool::from(CFBoolean::wrap_under_get_rule(ascii as CFBooleanRef)),
            );
            CFRelease(source);
            result
        }
    };
    LANGUAGE.store(language.map_or(0, |korean| 1 + korean as u8), Ordering::Relaxed);
}

extern "C" fn input_source_changed(_: CFTypeRef, _: CFTypeRef, _: CFStringRef, _: CFTypeRef, _: CFTypeRef) {
    read_input_source();
}

/// Follows the input source for as long as the app runs. Call once, on the main thread.
pub fn watch_input_source() {
    const DELIVER_IMMEDIATELY: isize = 4; // also while the app is in the background
    unsafe {
        CFNotificationCenterAddObserver(
            CFNotificationCenterGetDistributedCenter(),
            std::ptr::null(),
            input_source_changed,
            kTISNotifySelectedKeyboardInputSourceChanged,
            std::ptr::null(),
            DELIVER_IMMEDIATELY,
        );
    }
    read_input_source();
}

/// A password field or the like has asked macOS to keep typing private.
pub fn secure_input() -> bool {
    unsafe { IsSecureEventInputEnabled() != 0 }
}

pub struct Listener {
    stop: Arc<AtomicBool>,
    thread: JoinHandle<()>,
}

pub fn permission_granted() -> bool {
    unsafe { CGPreflightListenEventAccess() }
}

/// Registers the app in the Input Monitoring list and shows the system prompt once.
pub fn request_permission() {
    unsafe { CGRequestListenEventAccess() };
}

pub fn start(sink: Arc<Pending>) -> Result<Listener, String> {
    if !permission_granted() {
        return Err(PERMISSION_MSG.to_string());
    }
    let stop = Arc::new(AtomicBool::new(false));
    let (ready_tx, ready_rx) = mpsc::channel::<Result<(), String>>();
    let thread_stop = stop.clone();
    let thread = std::thread::spawn(move || {
        let events = vec![
            CGEventType::KeyDown,
            CGEventType::FlagsChanged,
            CGEventType::LeftMouseDown,
            CGEventType::RightMouseDown,
            CGEventType::OtherMouseDown,
            CGEventType::MouseMoved,
            CGEventType::LeftMouseDragged,
            CGEventType::RightMouseDragged,
            CGEventType::OtherMouseDragged,
            CGEventType::ScrollWheel,
        ];
        let port = Arc::new(AtomicUsize::new(0));
        let cb_port = port.clone();
        let tap = CGEventTap::new(
            CGEventTapLocation::Session,
            CGEventTapPlacement::HeadInsertEventTap,
            CGEventTapOptions::ListenOnly,
            events,
            move |_proxy, etype, event: &CGEvent| {
                // Mouse moves are by far the most frequent: add and leave, before anything else.
                if matches!(etype, CGEventType::MouseMoved) {
                    sink.apply(mouse_move(event));
                    return CallbackResult::Keep;
                }
                if matches!(
                    etype,
                    CGEventType::TapDisabledByTimeout | CGEventType::TapDisabledByUserInput
                ) {
                    // macOS switches a tap off after a timeout or user input and never turns it back on.
                    unsafe { CGEventTapEnable(cb_port.load(Ordering::SeqCst) as CFMachPortRef, true) };
                    return CallbackResult::Keep;
                }
                if let Some(ev) = to_input_event(etype, event) {
                    sink.apply(ev);
                }
                CallbackResult::Keep
            },
        );
        let tap = match tap {
            Ok(tap) => tap,
            Err(()) => {
                let _ = ready_tx.send(Err(PERMISSION_MSG.to_string()));
                return;
            }
        };
        port.store(tap.mach_port().as_concrete_TypeRef() as usize, Ordering::SeqCst);
        let source = tap
            .mach_port()
            .create_runloop_source(0)
            .expect("CFRunLoopSource creation failed");
        CFRunLoop::get_current().add_source(&source, unsafe { kCFRunLoopCommonModes });
        tap.enable();
        let _ = ready_tx.send(Ok(()));

        // Poll the stop flag between run-loop slices, so stop() never races a not-yet-running loop.
        while !thread_stop.load(Ordering::SeqCst) {
            CFRunLoop::run_in_mode(unsafe { kCFRunLoopDefaultMode }, Duration::from_millis(200), false);
        }
        // `tap` drops here, which invalidates the event port.
        drop(tap);
    });

    match ready_rx.recv() {
        Ok(Ok(())) => Ok(Listener { stop, thread }),
        Ok(Err(e)) => {
            let _ = thread.join();
            Err(e)
        }
        Err(_) => Err("input listener thread exited before starting".to_string()),
    }
}

impl Listener {
    pub fn stop(self) {
        self.stop.store(true, Ordering::SeqCst);
        let _ = self.thread.join();
    }
}

/// macOS virtual keycode (kVK_* in HIToolbox/Events.h) to W3C KeyboardEvent.code.
fn mac_key_name(code: u16) -> Option<&'static str> {
    Some(match code {
        0x00 => "KeyA",
        0x01 => "KeyS",
        0x02 => "KeyD",
        0x03 => "KeyF",
        0x04 => "KeyH",
        0x05 => "KeyG",
        0x06 => "KeyZ",
        0x07 => "KeyX",
        0x08 => "KeyC",
        0x09 => "KeyV",
        0x0B => "KeyB",
        0x0C => "KeyQ",
        0x0D => "KeyW",
        0x0E => "KeyE",
        0x0F => "KeyR",
        0x10 => "KeyY",
        0x11 => "KeyT",
        0x12 => "Digit1",
        0x13 => "Digit2",
        0x14 => "Digit3",
        0x15 => "Digit4",
        0x16 => "Digit6",
        0x17 => "Digit5",
        0x18 => "Equal",
        0x19 => "Digit9",
        0x1A => "Digit7",
        0x1B => "Minus",
        0x1C => "Digit8",
        0x1D => "Digit0",
        0x1E => "BracketRight",
        0x1F => "KeyO",
        0x20 => "KeyU",
        0x21 => "BracketLeft",
        0x22 => "KeyI",
        0x23 => "KeyP",
        0x24 => "Enter",
        0x25 => "KeyL",
        0x26 => "KeyJ",
        0x27 => "Quote",
        0x28 => "KeyK",
        0x29 => "Semicolon",
        0x2A => "Backslash",
        0x2B => "Comma",
        0x2C => "Slash",
        0x2D => "KeyN",
        0x2E => "KeyM",
        0x2F => "Period",
        0x30 => "Tab",
        0x31 => "Space",
        0x32 => "Backquote",
        0x33 => "Backspace",
        0x35 => "Escape",
        0x36 => "MetaRight",
        0x37 => "MetaLeft",
        0x38 => "ShiftLeft",
        0x39 => "CapsLock",
        0x3A => "AltLeft",
        0x3B => "ControlLeft",
        0x3C => "ShiftRight",
        0x3D => "AltRight",
        0x3E => "ControlRight",
        0x3F => "Fn",
        0x73 => "Home",
        0x74 => "PageUp",
        0x75 => "Delete",
        0x77 => "End",
        0x79 => "PageDown",
        0x7B => "ArrowLeft",
        0x7C => "ArrowRight",
        0x7D => "ArrowDown",
        0x7E => "ArrowUp",
        _ => return None,
    })
}

/// The key a flagsChanged event pressed down, `None` for a release. Such events never auto-repeat.
fn modifier_press(code: u16, flags: u64) -> Option<&'static str> {
    // The key's own bit, left and right apart (NX_DEVICE* in IOKit/hidsystem/IOLLEvent.h).
    let down = match code {
        // Caps Lock sends one event per press and its flag is the lock light, not the key.
        0x39 => return mac_key_name(code),
        0x3B => 0x0001,
        0x38 => 0x0002,
        0x3C => 0x0004,
        0x37 => 0x0008,
        0x36 => 0x0010,
        0x3A => 0x0020,
        0x3D => 0x0040,
        0x3E => 0x2000,
        0x3F => CGEventFlags::CGEventFlagSecondaryFn.bits(),
        _ => return None,
    };
    mac_key_name(code).filter(|_| flags & down != 0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stats::key_index;

    #[test]
    fn input_sources_are_korean_english_or_unknown() {
        assert_eq!(
            korean("com.apple.inputmethod.Korean.2SetKorean", "ko", false),
            Some(true)
        );
        assert_eq!(korean("com.apple.inputmethod.Korean.3SetKorean", "ko", false), None);
        assert_eq!(korean("com.apple.keylayout.ABC", "en", true), Some(false));
        assert_eq!(
            korean("com.apple.inputmethod.Kotoeri.RomajiTyping.Japanese", "ja", false),
            None
        );
    }

    #[test]
    fn mapped_keys_are_ranked_names() {
        assert_eq!(mac_key_name(0x00), Some("KeyA"));
        assert_eq!(mac_key_name(0x31), Some("Space"));
        assert_eq!(mac_key_name(0x33), Some("Backspace"));
        assert_eq!(mac_key_name(0x7F), None); // not mapped: counted in total only
        for code in 0..=0x7Fu16 {
            if let Some(name) = mac_key_name(code) {
                assert!(key_index(name).is_some(), "{name} is not in KEY_CODES");
            }
        }
    }

    #[test]
    fn a_modifier_counts_when_pressed_not_when_released() {
        let fn_bit = CGEventFlags::CGEventFlagSecondaryFn.bits();
        for (code, bit, name) in [
            (0x38, 0x0002, "ShiftLeft"),
            (0x3C, 0x0004, "ShiftRight"),
            (0x3B, 0x0001, "ControlLeft"),
            (0x3E, 0x2000, "ControlRight"),
            (0x3A, 0x0020, "AltLeft"),
            (0x3D, 0x0040, "AltRight"),
            (0x37, 0x0008, "MetaLeft"),
            (0x36, 0x0010, "MetaRight"),
            (0x3F, fn_bit, "Fn"),
        ] {
            assert_eq!(modifier_press(code, bit), Some(name));
            assert_eq!(modifier_press(code, 0), None, "{name} released");
        }
        // Left Shift let go while right Shift is still held.
        assert_eq!(modifier_press(0x38, 0x0002_0004), None);
        // Caps Lock: one event per press, whether it turns the light on or off.
        assert_eq!(modifier_press(0x39, 0x0001_0000), Some("CapsLock"));
        assert_eq!(modifier_press(0x39, 0), Some("CapsLock"));
        assert_eq!(modifier_press(0x00, u64::MAX), None, "not a modifier");
    }
}

fn mouse_move(event: &CGEvent) -> InputEvent {
    InputEvent::MouseMove {
        dx: event.get_integer_value_field(EventField::MOUSE_EVENT_DELTA_X) as f64,
        dy: event.get_integer_value_field(EventField::MOUSE_EVENT_DELTA_Y) as f64,
    }
}

fn to_input_event(etype: CGEventType, event: &CGEvent) -> Option<InputEvent> {
    match etype {
        CGEventType::FlagsChanged => {
            let code = event.get_integer_value_field(EventField::KEYBOARD_EVENT_KEYCODE);
            modifier_press(code as u16, event.get_flags().bits()).map(|name| InputEvent::Key(Some(name)))
        }
        CGEventType::KeyDown => {
            let code = event.get_integer_value_field(EventField::KEYBOARD_EVENT_KEYCODE);
            // Auto-repeat is holding a key down, not a new press. 0xB3 is the extra key-down some Macs
            // send for the Fn (globe) key, which flagsChanged has already counted.
            if event.get_integer_value_field(EventField::KEYBOARD_EVENT_AUTOREPEAT) != 0 || code == 0xB3 {
                None
            } else {
                let language = match LANGUAGE.load(Ordering::Relaxed) {
                    0 => None,
                    n => Some(n == 2),
                };
                Some(InputEvent::Key(
                    mac_key_name(code as u16).map(|name| in_language(name, language)),
                ))
            }
        }
        CGEventType::LeftMouseDown => Some(InputEvent::Click(Button::Left)),
        CGEventType::RightMouseDown => Some(InputEvent::Click(Button::Right)),
        CGEventType::OtherMouseDown => {
            // Button number 2 is the middle button; back/forward buttons are ignored.
            match event.get_integer_value_field(EventField::MOUSE_EVENT_BUTTON_NUMBER) {
                2 => Some(InputEvent::Click(Button::Middle)),
                _ => None,
            }
        }
        CGEventType::ScrollWheel => {
            // Vertical axis only. Line delta for wheels, point delta for trackpads (continuous).
            let continuous = event.get_integer_value_field(EventField::SCROLL_WHEEL_EVENT_IS_CONTINUOUS) != 0;
            let momentum = event.get_integer_value_field(SCROLL_MOMENTUM_PHASE);
            let line = event.get_double_value_field(EventField::SCROLL_WHEEL_EVENT_FIXED_POINT_DELTA_AXIS_1);
            let point = event.get_integer_value_field(EventField::SCROLL_WHEEL_EVENT_POINT_DELTA_AXIS_1) as f64;
            scroll_turns(continuous, momentum, line, point).map(|turns| InputEvent::Wheel { turns })
        }
        CGEventType::MouseMoved
        | CGEventType::LeftMouseDragged
        | CGEventType::RightMouseDragged
        | CGEventType::OtherMouseDragged => Some(mouse_move(event)),
        _ => None,
    }
}
