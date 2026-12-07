//! Windows backend: rdev global hook. rdev::listen blocks forever and cannot be stopped,
//! so one hook thread is spawned for the process and events go to the sink only while started.
//! UNTESTED on Windows.

use std::sync::{Arc, Mutex, Once};

use rdev::{Button as RButton, Event, EventType};

use crate::stats::{notches_to_turns, Button, InputEvent, Pending};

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
            let res = rdev::listen(move |event: Event| {
                let guard = ACTIVE_SINK.lock().unwrap();
                let Some(sink) = guard.as_ref() else {
                    last = None; // do not count the jump from movement while stopped
                    return;
                };
                let ev = match event.event_type {
                    EventType::KeyPress(_) => Some(InputEvent::Key),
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
