//! macOS backend: listen-only CGEventTap. rdev is not used here because its keyboard
//! path calls TIS (keyboard layout) APIs off the main queue, which aborts on recent macOS.
//! shortcut: a listen-only tap sees key identity too, but we read only the auto-repeat flag and never the keycode.

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::Duration;

use core_foundation::base::TCFType;
use core_foundation::mach_port::CFMachPortRef;
use core_foundation::runloop::{kCFRunLoopCommonModes, kCFRunLoopDefaultMode, CFRunLoop};
use core_graphics::event::{
    CGEvent, CGEventTap, CGEventTapLocation, CGEventTapOptions, CGEventTapPlacement, CGEventType,
    CallbackResult, EventField,
};

use crate::stats::{scroll_turns, Button, InputEvent, Pending};

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGPreflightListenEventAccess() -> bool;
    fn CGRequestListenEventAccess() -> bool;
    fn CGEventTapEnable(tap: CFMachPortRef, enable: bool);
}

/// kCGScrollWheelEventMomentumPhase (CGEventTypes.h); not exposed by the core-graphics crate.
const SCROLL_MOMENTUM_PHASE: u32 = 123;

pub const PERMISSION_MSG: &str = "Input Monitoring permission is required. Open System Settings > Privacy & Security > Input Monitoring, allow Desktrace, then restart the app.";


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
                if matches!(etype, CGEventType::TapDisabledByTimeout | CGEventType::TapDisabledByUserInput) {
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

fn to_input_event(etype: CGEventType, event: &CGEvent) -> Option<InputEvent> {
    match etype {
        CGEventType::KeyDown => {
            // Auto-repeat is holding a key down, not a new press.
            if event.get_integer_value_field(EventField::KEYBOARD_EVENT_AUTOREPEAT) != 0 {
                None
            } else {
                Some(InputEvent::Key)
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
        | CGEventType::OtherMouseDragged => Some(InputEvent::MouseMove {
            dx: event.get_integer_value_field(EventField::MOUSE_EVENT_DELTA_X) as f64,
            dy: event.get_integer_value_field(EventField::MOUSE_EVENT_DELTA_Y) as f64,
        }),
        _ => None,
    }
}
