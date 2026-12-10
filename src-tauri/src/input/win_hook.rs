//! What the Windows low-level hooks mean, without any Windows call, so it is tested on every system.
//! A key is identified by its scan code, the physical position, whatever the layout. Nothing is ever
//! translated into text.

use std::collections::HashSet;

use crate::stats::{notches_to_turns, Button, InputEvent};

const VK_PACKET: u32 = 0xE7;
/// One wheel notch. High-resolution wheels and touchpads report parts of it.
const WHEEL_DELTA: f64 = 120.0;

const WM_MOUSEMOVE: u32 = 0x0200;
const WM_LBUTTONDOWN: u32 = 0x0201;
const WM_RBUTTONDOWN: u32 = 0x0204;
const WM_MBUTTONDOWN: u32 = 0x0207;
const WM_MOUSEWHEEL: u32 = 0x020A;

/// What has to be remembered from one hook event to the next.
#[derive(Default)]
pub struct Hook {
    /// Where the pointer was, unless it moved while counting was stopped.
    pub last: Option<(i32, i32)>,
    /// Keys currently down, so OS auto-repeat counts once.
    held: HashSet<u32>,
}

impl Hook {
    /// One WH_KEYBOARD_LL event.
    pub fn key(&mut self, scan: u32, vk: u32, extended: bool, down: bool) -> Option<InputEvent> {
        // VK_PACKET is text sent by a program and its "scan code" is the character: not a key, never read.
        // 0x21D is the Ctrl that Windows adds to AltGr, 0x22A (or extended 0x2A) the Shift it adds around
        // some navigation keys: nobody pressed those.
        if vk == VK_PACKET || scan == 0x21D || scan == 0x22A || (scan == 0x2A && extended) {
            return None;
        }
        // Some software sends no scan code; its virtual key still tells held keys apart.
        let id = if scan == 0 {
            0x10000 | vk
        } else {
            scan << 1 | extended as u32
        };
        if !down {
            self.held.remove(&id);
            return None;
        }
        // The Korean 한/영 and 한자 keys of some keyboards never report their release.
        let released = !matches!(scan, 0x71 | 0x72 | 0xF1 | 0xF2);
        if released && !self.held.insert(id) {
            return None;
        }
        Some(InputEvent::Key(key_name(scan, extended)))
    }

    /// One WH_MOUSE_LL event. `data` is MSLLHOOKSTRUCT.mouseData, whose high word is the wheel movement.
    pub fn mouse(&mut self, message: u32, x: i32, y: i32, data: u32) -> Option<InputEvent> {
        match message {
            WM_LBUTTONDOWN => Some(InputEvent::Click(Button::Left)),
            WM_RBUTTONDOWN => Some(InputEvent::Click(Button::Right)),
            WM_MBUTTONDOWN => Some(InputEvent::Click(Button::Middle)),
            // Vertical wheel only, as on macOS.
            WM_MOUSEWHEEL => {
                let delta = (data >> 16) as u16 as i16;
                Some(InputEvent::Wheel {
                    turns: notches_to_turns(f64::from(delta) / WHEEL_DELTA),
                })
            }
            WM_MOUSEMOVE => {
                let (px, py) = self.last.replace((x, y))?;
                Some(InputEvent::MouseMove {
                    dx: f64::from(x - px),
                    dy: f64::from(y - py),
                })
            }
            _ => None,
        }
    }
}

/// `Some(true)` for Hangul, `Some(false)` for Latin letters, `None` when it cannot be told.
/// `langid` is the focused window's layout, `conversion` what its IME answered.
pub fn korean(langid: u16, conversion: Option<usize>) -> Option<bool> {
    const IME_CMODE_NATIVE: usize = 1;
    match langid & 0x3FF {
        0x12 => conversion.map(|mode| mode & IME_CMODE_NATIVE != 0),
        0 | 0x04 | 0x11 => None, // no layout, Chinese, Japanese
        _ => Some(false),
    }
}

/// Scan code (set 1) to W3C KeyboardEvent.code, for the keys that are ranked.
fn key_name(scan: u32, extended: bool) -> Option<&'static str> {
    if extended {
        return Some(match scan {
            0x47 => "Home",
            0x48 => "ArrowUp",
            0x49 => "PageUp",
            0x4B => "ArrowLeft",
            0x4D => "ArrowRight",
            0x4F => "End",
            0x50 => "ArrowDown",
            0x51 => "PageDown",
            0x1D => "ControlRight",
            0x36 => "ShiftRight",
            0x38 => "AltRight",
            0x53 => "Delete",
            0x5B => "MetaLeft",
            0x5C => "MetaRight",
            _ => return None,
        });
    }
    Some(match scan {
        0x01 => "Escape",
        0x02 => "Digit1",
        0x03 => "Digit2",
        0x04 => "Digit3",
        0x05 => "Digit4",
        0x06 => "Digit5",
        0x07 => "Digit6",
        0x08 => "Digit7",
        0x09 => "Digit8",
        0x0A => "Digit9",
        0x0B => "Digit0",
        0x0C => "Minus",
        0x0D => "Equal",
        0x0E => "Backspace",
        0x0F => "Tab",
        0x10 => "KeyQ",
        0x11 => "KeyW",
        0x12 => "KeyE",
        0x13 => "KeyR",
        0x14 => "KeyT",
        0x15 => "KeyY",
        0x16 => "KeyU",
        0x17 => "KeyI",
        0x18 => "KeyO",
        0x19 => "KeyP",
        0x1A => "BracketLeft",
        0x1B => "BracketRight",
        0x1C => "Enter",
        0x1D => "ControlLeft",
        0x1E => "KeyA",
        0x1F => "KeyS",
        0x20 => "KeyD",
        0x21 => "KeyF",
        0x22 => "KeyG",
        0x23 => "KeyH",
        0x24 => "KeyJ",
        0x25 => "KeyK",
        0x26 => "KeyL",
        0x27 => "Semicolon",
        0x28 => "Quote",
        0x29 => "Backquote",
        0x2A => "ShiftLeft",
        0x2B => "Backslash",
        0x2C => "KeyZ",
        0x2D => "KeyX",
        0x2E => "KeyC",
        0x2F => "KeyV",
        0x30 => "KeyB",
        0x31 => "KeyN",
        0x32 => "KeyM",
        0x33 => "Comma",
        0x34 => "Period",
        0x35 => "Slash",
        0x36 => "ShiftRight",
        0x38 => "AltLeft",
        0x39 => "Space",
        0x3A => "CapsLock",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stats::{key_index, Pending};

    fn name(event: Option<InputEvent>) -> Option<&'static str> {
        match event {
            Some(InputEvent::Key(name)) => name,
            other => panic!("not a key: {other:?}"),
        }
    }

    #[test]
    fn names_are_physical_positions_and_ranked_names() {
        let mut hook = Hook::default();
        // The German Z key sits where Y is on a US keyboard; the virtual key does not matter.
        assert_eq!(name(hook.key(0x15, 0x5A, false, true)), Some("KeyY"));
        assert_eq!(name(hook.key(0x4B, 0x25, true, true)), Some("ArrowLeft"));
        assert_eq!(
            name(hook.key(0x4B, 0x64, false, true)),
            None,
            "numpad 4 is not the arrow"
        );
        for scan in 0..0x80 {
            for extended in [false, true] {
                if let Some(n) = key_name(scan, extended) {
                    assert!(key_index(n).is_some(), "{n} is not in KEY_CODES");
                }
            }
        }
    }

    #[test]
    fn modifiers_are_ranked_left_and_right_apart() {
        let mut hook = Hook::default();
        for (scan, extended, expected) in [
            (0x2A, false, "ShiftLeft"),
            (0x36, true, "ShiftRight"),
            (0x1D, false, "ControlLeft"),
            (0x1D, true, "ControlRight"),
            (0x38, false, "AltLeft"),
            (0x38, true, "AltRight"),
            (0x5B, true, "MetaLeft"),
            (0x5C, true, "MetaRight"),
            (0x3A, false, "CapsLock"),
        ] {
            assert_eq!(name(hook.key(scan, 0, extended, true)), Some(expected));
        }
    }

    #[test]
    fn layout_and_ime_mode_give_the_input_language() {
        assert_eq!(korean(0x0412, Some(1)), Some(true));
        assert_eq!(korean(0x0412, Some(0)), Some(false));
        assert_eq!(korean(0x0412, None), None, "the IME did not answer");
        assert_eq!(korean(0x0409, None), Some(false));
        assert_eq!(korean(0x0411, Some(1)), None);
        assert_eq!(korean(0, None), None);
    }

    #[test]
    fn a_held_key_counts_once_ranked_or_not() {
        let mut hook = Hook::default();
        // A, left Shift, right Shift (reported as extended), F5, numpad 1, and a key without a scan code.
        for (scan, vk, ext) in [
            (0x1E, 0x41, false),
            (0x2A, 0xA0, false),
            (0x36, 0xA1, true),
            (0x3F, 0x74, false),
            (0x4F, 0x61, false),
            (0, 0xB3, false),
        ] {
            assert!(hook.key(scan, vk, ext, true).is_some());
            assert!(hook.key(scan, vk, ext, true).is_none(), "{scan:#x} repeated");
            hook.key(scan, vk, ext, false);
            assert!(hook.key(scan, vk, ext, true).is_some(), "{scan:#x} pressed again");
        }
    }

    #[test]
    fn what_nobody_pressed_is_not_counted_and_hangul_keys_need_no_release() {
        let mut hook = Hook::default();
        assert!(hook.key(0x21D, 0xA2, false, true).is_none(), "AltGr's Ctrl");
        assert!(hook.key(0x2A, 0x10, true, true).is_none(), "added Shift");
        assert!(
            hook.key(0xD55C, VK_PACKET, false, true).is_none(),
            "text from a program"
        );
        assert!(hook.held.is_empty());
        for scan in [0xF1, 0xF2, 0xF2] {
            assert!(hook.key(scan, 0x15, false, true).is_some());
        }
    }

    #[test]
    fn parts_of_a_notch_add_up_in_both_directions() {
        let mut hook = Hook::default();
        let counted = Pending::default();
        for delta in [15i16, -15] {
            for _ in 0..96 {
                counted.apply(hook.mouse(WM_MOUSEWHEEL, 0, 0, u32::from(delta as u16) << 16).unwrap());
            }
        }
        // 192 eighths of a notch are 24 notches, one turn.
        assert!((counted.take().wheel_turns - 1.0).abs() < 0.001);
    }

    #[test]
    fn the_first_move_after_a_stop_is_not_a_jump() {
        let mut hook = Hook::default();
        assert!(hook.mouse(WM_MOUSEMOVE, 500, 500, 0).is_none());
        assert!(
            matches!(hook.mouse(WM_MOUSEMOVE, 503, 496, 0), Some(InputEvent::MouseMove { dx, dy }) if dx == 3.0 && dy == -4.0)
        );
        hook.last = None;
        assert!(hook.mouse(WM_MOUSEMOVE, 0, 0, 0).is_none());
    }
}
