//! Windows backend: rdev global hook. rdev::listen blocks forever and cannot be stopped,
//! so one hook thread is spawned for the process and events go to the sink only while started.
//! UNTESTED on Windows.

use std::sync::{Arc, Mutex, Once};

use rdev::{Button as RButton, Event, EventType, Key};

use crate::stats::{key_index, notches_to_turns, Button, InputEvent, Pending, N_KEYS};

type Sink = Arc<Pending>;

static ACTIVE_SINK: Mutex<Option<Sink>> = Mutex::new(None);
static SPAWN_HOOK: Once = Once::new();

pub fn permission_granted() -> bool {
    true // rdev needs no OS permission
}

pub fn request_permission() {}

pub struct Listener;

pub fn start(sink: Sink) -> Result<Listener, String> {
    *ACTIVE_SINK.lock().unwrap() = Some(sink);
    SPAWN_HOOK.call_once(|| {
        std::thread::spawn(|| {
            let mut last: Option<(f64, f64)> = None;
            // Keys currently held, so OS auto-repeat (repeated KeyPress) counts once.
            let mut held = [false; N_KEYS];
            let res = rdev::listen(move |event: Event| {
                let guard = ACTIVE_SINK.lock().unwrap();
                let Some(sink) = guard.as_ref() else {
                    last = None; // do not count the jump from movement while stopped
                    return;
                };
                let ev = match event.event_type {
                    EventType::KeyPress(key) => {
                        let name = key_name(key);
                        match name.and_then(key_index) {
                            Some(i) if held[i] => None, // auto-repeat
                            Some(i) => {
                                held[i] = true;
                                Some(InputEvent::Key(name))
                            }
                            None => Some(InputEvent::Key(None)),
                        }
                    }
                    EventType::KeyRelease(key) => {
                        if let Some(i) = key_name(key).and_then(key_index) {
                            held[i] = false;
                        }
                        None
                    }
                    EventType::ButtonPress(RButton::Left) => Some(InputEvent::Click(Button::Left)),
                    EventType::ButtonPress(RButton::Right) => Some(InputEvent::Click(Button::Right)),
                    EventType::ButtonPress(RButton::Middle) => Some(InputEvent::Click(Button::Middle)),
                    EventType::Wheel { delta_y, .. } => Some(InputEvent::Wheel { turns: notches_to_turns(delta_y as f64 / 120.0) }),
                    EventType::MouseMove { x, y } => {
                        let (dx, dy) = last.map_or((0.0, 0.0), |(px, py)| (x - px, y - py));
                        last = Some((x, y));
                        Some(InputEvent::MouseMove { dx, dy })
                    }
                    _ => None,
                };
                if let Some(ev) = ev {
                    sink.apply(ev);
                }
            });
            if let Err(e) = res {
                eprintln!("rdev listen failed: {e:?}");
            }
        });
    });
    Ok(Listener)
}

impl Listener {
    pub fn stop(self) {
        *ACTIVE_SINK.lock().unwrap() = None;
    }
}

/// Windows virtual-key (rdev::Key) to W3C KeyboardEvent.code. shortcut: VK codes follow the active
/// layout, so a non-US layout may name a different physical key; scan codes would be exact but rdev does not expose them.
fn key_name(key: Key) -> Option<&'static str> {
    Some(match key {
        Key::KeyA => "KeyA", Key::KeyB => "KeyB", Key::KeyC => "KeyC", Key::KeyD => "KeyD",
        Key::KeyE => "KeyE", Key::KeyF => "KeyF", Key::KeyG => "KeyG", Key::KeyH => "KeyH",
        Key::KeyI => "KeyI", Key::KeyJ => "KeyJ", Key::KeyK => "KeyK", Key::KeyL => "KeyL",
        Key::KeyM => "KeyM", Key::KeyN => "KeyN", Key::KeyO => "KeyO", Key::KeyP => "KeyP",
        Key::KeyQ => "KeyQ", Key::KeyR => "KeyR", Key::KeyS => "KeyS", Key::KeyT => "KeyT",
        Key::KeyU => "KeyU", Key::KeyV => "KeyV", Key::KeyW => "KeyW", Key::KeyX => "KeyX",
        Key::KeyY => "KeyY", Key::KeyZ => "KeyZ",
        Key::Num0 => "Digit0", Key::Num1 => "Digit1", Key::Num2 => "Digit2", Key::Num3 => "Digit3",
        Key::Num4 => "Digit4", Key::Num5 => "Digit5", Key::Num6 => "Digit6", Key::Num7 => "Digit7",
        Key::Num8 => "Digit8", Key::Num9 => "Digit9",
        Key::Space => "Space", Key::Return => "Enter", Key::Backspace => "Backspace", Key::Tab => "Tab",
        Key::Escape => "Escape", Key::Delete => "Delete", Key::Home => "Home", Key::End => "End",
        Key::PageUp => "PageUp", Key::PageDown => "PageDown",
        Key::LeftArrow => "ArrowLeft", Key::RightArrow => "ArrowRight", Key::UpArrow => "ArrowUp", Key::DownArrow => "ArrowDown",
        Key::Comma => "Comma", Key::Dot => "Period", Key::SemiColon => "Semicolon", Key::Quote => "Quote",
        Key::Slash => "Slash", Key::BackSlash => "Backslash", Key::Minus => "Minus", Key::Equal => "Equal",
        Key::BackQuote => "Backquote", Key::LeftBracket => "BracketLeft", Key::RightBracket => "BracketRight",
        _ => return None,
    })
}
