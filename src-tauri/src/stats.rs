//! Pure counting and aggregation. Stores totals only: per-key counters live in memory until saved
//! as per-day and per-hour totals, and only top three rankings are ever read back out,
//! plus the last key pressed, which stays in memory until the dashboard takes it.

use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};

use serde::Serialize;

#[derive(Clone, Copy, Debug)]
pub enum Button {
    Left,
    Right,
    Middle,
}

/// W3C KeyboardEvent.code names of the keys that are ranked. Sorted, for binary search.
/// A letter pressed with a known input language is saved as "KeyD.en" or "KeyD.ko"; plain "KeyD" is one
/// whose language is unknown, including everything saved before languages were told apart.
pub const KEY_CODES: &[&str] = &[
    "AltLeft",
    "AltRight",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "Backquote",
    "Backslash",
    "Backspace",
    "BracketLeft",
    "BracketRight",
    "CapsLock",
    "Comma",
    "ControlLeft",
    "ControlRight",
    "Delete",
    "Digit0",
    "Digit1",
    "Digit2",
    "Digit3",
    "Digit4",
    "Digit5",
    "Digit6",
    "Digit7",
    "Digit8",
    "Digit9",
    "End",
    "Enter",
    "Equal",
    "Escape",
    "Fn",
    "Home",
    "KeyA",
    "KeyA.en",
    "KeyA.ko",
    "KeyB",
    "KeyB.en",
    "KeyB.ko",
    "KeyC",
    "KeyC.en",
    "KeyC.ko",
    "KeyD",
    "KeyD.en",
    "KeyD.ko",
    "KeyE",
    "KeyE.en",
    "KeyE.ko",
    "KeyF",
    "KeyF.en",
    "KeyF.ko",
    "KeyG",
    "KeyG.en",
    "KeyG.ko",
    "KeyH",
    "KeyH.en",
    "KeyH.ko",
    "KeyI",
    "KeyI.en",
    "KeyI.ko",
    "KeyJ",
    "KeyJ.en",
    "KeyJ.ko",
    "KeyK",
    "KeyK.en",
    "KeyK.ko",
    "KeyL",
    "KeyL.en",
    "KeyL.ko",
    "KeyM",
    "KeyM.en",
    "KeyM.ko",
    "KeyN",
    "KeyN.en",
    "KeyN.ko",
    "KeyO",
    "KeyO.en",
    "KeyO.ko",
    "KeyP",
    "KeyP.en",
    "KeyP.ko",
    "KeyQ",
    "KeyQ.en",
    "KeyQ.ko",
    "KeyR",
    "KeyR.en",
    "KeyR.ko",
    "KeyS",
    "KeyS.en",
    "KeyS.ko",
    "KeyT",
    "KeyT.en",
    "KeyT.ko",
    "KeyU",
    "KeyU.en",
    "KeyU.ko",
    "KeyV",
    "KeyV.en",
    "KeyV.ko",
    "KeyW",
    "KeyW.en",
    "KeyW.ko",
    "KeyX",
    "KeyX.en",
    "KeyX.ko",
    "KeyY",
    "KeyY.en",
    "KeyY.ko",
    "KeyZ",
    "KeyZ.en",
    "KeyZ.ko",
    "MetaLeft",
    "MetaRight",
    "Minus",
    "PageDown",
    "PageUp",
    "Period",
    "Quote",
    "Semicolon",
    "ShiftLeft",
    "ShiftRight",
    "Slash",
    "Space",
    "Tab",
];
pub const N_KEYS: usize = KEY_CODES.len();

pub fn key_index(code: &str) -> Option<usize> {
    KEY_CODES.binary_search(&code).ok()
}

/// The name to count a press under. Only letter keys are told apart by input language.
pub fn in_language(name: &'static str, korean: Option<bool>) -> &'static str {
    match (korean, key_index(name)) {
        // The two language names follow their letter in KEY_CODES.
        (Some(korean), Some(i)) if is_letter(name) => KEY_CODES[i + 1 + korean as usize],
        _ => name,
    }
}

pub fn is_letter(name: &str) -> bool {
    name.len() == 4 && name.starts_with("Key")
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct KeyTally(pub [u64; N_KEYS]);

impl Default for KeyTally {
    fn default() -> Self {
        KeyTally([0; N_KEYS])
    }
}

#[derive(Clone, Copy, Debug)]
pub enum InputEvent {
    /// Key press with its physical key name, or None for keys we do not rank (still counted in total).
    Key(Option<&'static str>),
    Click(Button),
    MouseMove {
        dx: f64,
        dy: f64,
    },
    /// Wheel movement already converted to turns, always >= 0.
    Wheel {
        turns: f64,
    },
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Delta {
    pub keys: u64,
    pub left: u64,
    pub right: u64,
    pub middle: u64,
    pub move_px: f64,
    pub wheel_turns: f64,
    pub by_key: KeyTally,
}

impl Delta {
    pub fn merge(&mut self, other: &Delta) {
        self.keys += other.keys;
        self.left += other.left;
        self.right += other.right;
        self.middle += other.middle;
        self.move_px += other.move_px;
        self.wheel_turns += other.wheel_turns;
        for (a, b) in self.by_key.0.iter_mut().zip(other.by_key.0.iter()) {
            *a += b;
        }
    }

    pub fn is_empty(&self) -> bool {
        *self == Delta::default()
    }
}

/// Counts waiting to be saved. Lock-free so the input callback never waits on the database.
/// Mouse distance is kept in micro-pixels so it can live in an integer atomic.
pub struct Pending {
    /// Keys since launch. Never taken out, so the menu bar icon can follow it without the database.
    typed: AtomicU64,
    keys: AtomicU64,
    left: AtomicU64,
    right: AtomicU64,
    middle: AtomicU64,
    move_micro: AtomicU64,
    wheel_micro: AtomicU64,
    by_key: [AtomicU64; N_KEYS],
    /// Index in KEY_CODES plus one of the latest ranked press; 0 when there is none. Never saved.
    last: AtomicUsize,
}

impl Default for Pending {
    fn default() -> Self {
        Pending {
            typed: AtomicU64::new(0),
            keys: AtomicU64::new(0),
            left: AtomicU64::new(0),
            right: AtomicU64::new(0),
            middle: AtomicU64::new(0),
            move_micro: AtomicU64::new(0),
            wheel_micro: AtomicU64::new(0),
            by_key: std::array::from_fn(|_| AtomicU64::new(0)),
            last: AtomicUsize::new(0),
        }
    }
}

impl Pending {
    pub fn apply(&self, ev: InputEvent) {
        let r = Ordering::Relaxed;
        match ev {
            InputEvent::Key(code) => {
                if let Some(code) = code {
                    self.rank(code);
                }
                self.typed.fetch_add(1, r);
                self.keys.fetch_add(1, r)
            }
            InputEvent::Click(Button::Left) => self.left.fetch_add(1, r),
            InputEvent::Click(Button::Right) => self.right.fetch_add(1, r),
            InputEvent::Click(Button::Middle) => self.middle.fetch_add(1, r),
            InputEvent::MouseMove { dx, dy } => self.move_micro.fetch_add((dx.hypot(dy) * 1e6) as u64, r),
            InputEvent::Wheel { turns } => self.wheel_micro.fetch_add((turns * 1e6) as u64, r),
        };
    }

    /// Adds to a key's ranking only; the total is counted by `apply`.
    pub fn rank(&self, code: &str) {
        if let Some(i) = key_index(code) {
            self.by_key[i].fetch_add(1, Ordering::Relaxed);
            self.last.store(i + 1, Ordering::Relaxed);
        }
    }

    /// The latest ranked key since the previous call, and forgets it.
    pub fn take_last(&self) -> Option<&'static str> {
        self.last
            .swap(0, Ordering::Relaxed)
            .checked_sub(1)
            .map(|i| KEY_CODES[i])
    }

    pub fn typed(&self) -> u64 {
        self.typed.load(Ordering::Relaxed)
    }

    /// Moves everything out. Call `put_back` if the save fails.
    pub fn take(&self) -> Delta {
        let r = Ordering::Relaxed;
        Delta {
            keys: self.keys.swap(0, r),
            left: self.left.swap(0, r),
            right: self.right.swap(0, r),
            middle: self.middle.swap(0, r),
            move_px: self.move_micro.swap(0, r) as f64 / 1e6,
            wheel_turns: self.wheel_micro.swap(0, r) as f64 / 1e6,
            by_key: KeyTally(std::array::from_fn(|i| self.by_key[i].swap(0, r))),
        }
    }

    pub fn put_back(&self, d: &Delta) {
        let r = Ordering::Relaxed;
        self.keys.fetch_add(d.keys, r);
        self.left.fetch_add(d.left, r);
        self.right.fetch_add(d.right, r);
        self.middle.fetch_add(d.middle, r);
        self.move_micro.fetch_add((d.move_px * 1e6) as u64, r);
        self.wheel_micro.fetch_add((d.wheel_turns * 1e6) as u64, r);
        for (a, n) in self.by_key.iter().zip(d.by_key.0.iter()) {
            a.fetch_add(*n, r);
        }
    }

    pub fn peek(&self) -> Delta {
        let r = Ordering::Relaxed;
        Delta {
            keys: self.keys.load(r),
            left: self.left.load(r),
            right: self.right.load(r),
            middle: self.middle.load(r),
            move_px: self.move_micro.load(r) as f64 / 1e6,
            wheel_turns: self.wheel_micro.load(r) as f64 / 1e6,
            by_key: KeyTally(std::array::from_fn(|i| self.by_key[i].load(r))),
        }
    }
}

/// Day totals plus per-hour activity (keys + clicks) for the chart.
#[derive(Debug, Default, PartialEq)]
pub struct DaySummary {
    pub total: Delta,
    pub hourly: [u64; 24],
}

/// `rows` are (hour 0-23, delta) pairs for one day.
pub fn summarize(rows: &[(u32, Delta)]) -> DaySummary {
    let mut s = DaySummary::default();
    for (hour, d) in rows {
        s.total.merge(d);
        if let Some(slot) = s.hourly.get_mut(*hour as usize) {
            *slot += d.keys + d.left + d.right + d.middle;
        }
    }
    s
}

/// shortcut: assumes 96 px per inch for OS mouse deltas; real DPI varies by mouse and display scaling, upgrade by reading per-display DPI.
pub fn px_to_meters(px: f64) -> f64 {
    px / 96.0 * 0.0254
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct KeyCount {
    pub key: String,
    pub count: u64,
}

/// Keys with the same name on screen share one row: left and right modifiers and, in English, a letter
/// typed in English with one whose language is unknown. They are still saved apart.
fn shown_as(mut key: String, english: bool) -> String {
    if matches!(key.as_str(), "AltRight" | "ControlRight" | "MetaRight" | "ShiftRight") {
        key.truncate(key.len() - "Right".len());
        key.push_str("Left");
    } else if english && key.ends_with(".en") {
        key.truncate(key.len() - ".en".len());
    }
    key
}

/// Top three keys by count, highest first; ties sorted by key name so the order is stable.
/// Pairs shown under the same name are summed, so today's saved and pending counts can be passed together.
pub fn top_keys(pairs: impl IntoIterator<Item = (String, u64)>, english: bool) -> Vec<KeyCount> {
    let mut totals = std::collections::BTreeMap::<String, u64>::new();
    for (key, count) in pairs {
        *totals.entry(shown_as(key, english)).or_default() += count;
    }
    let mut ranked: Vec<KeyCount> = totals
        .into_iter()
        .filter(|(_, count)| *count > 0)
        .map(|(key, count)| KeyCount { key, count })
        .collect();
    ranked.sort_by_key(|a| std::cmp::Reverse(a.count));
    ranked.truncate(3);
    ranked
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct HourKeys {
    pub keys: u64,
    pub top: Vec<KeyCount>,
    /// Presses saved before per-key hourly counts existed; `top` does not cover them.
    pub unranked: u64,
}

/// The 24 hours of one day. `rows` and `pairs` may repeat an hour (saved plus pending).
pub fn hour_keys(
    rows: &[(u32, Delta)],
    pairs: &[(u32, String, u64)],
    unranked: &[(u32, u64)],
    english: bool,
) -> Vec<HourKeys> {
    (0..24)
        .map(|h| HourKeys {
            keys: rows.iter().filter(|r| r.0 == h).map(|r| r.1.keys).sum(),
            top: top_keys(pairs.iter().filter(|p| p.0 == h).map(|p| (p.1.clone(), p.2)), english),
            unranked: unranked.iter().filter(|u| u.0 == h).map(|u| u.1).sum(),
        })
        .collect()
}

#[derive(Serialize)]
pub struct DashboardTotals {
    pub keys: u64,
    pub left_clicks: u64,
    pub right_clicks: u64,
    pub middle_clicks: u64,
    pub move_m: f64,
    pub wheel_turns: f64,
}

impl From<&Delta> for DashboardTotals {
    fn from(d: &Delta) -> Self {
        DashboardTotals {
            keys: d.keys,
            left_clicks: d.left,
            right_clicks: d.right,
            middle_clicks: d.middle,
            move_m: px_to_meters(d.move_px),
            wheel_turns: d.wheel_turns,
        }
    }
}

pub const NOTCHES_PER_TURN: f64 = 24.0;

/// shortcut: 24 notches per turn (Windows convention); a notch is one WHEEL_DELTA of 120 on Windows or one line on macOS, real mice differ.
pub fn notches_to_turns(notches: f64) -> f64 {
    notches.abs() / NOTCHES_PER_TURN
}

/// shortcut: trackpads have no notches, so 40 points of scroll counts as one notch; real trackpads and scroll speed differ.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))] // only the macOS input hook reads trackpad scroll
pub fn points_to_turns(points: f64) -> f64 {
    points.abs() / 40.0 / NOTCHES_PER_TURN
}

/// Vertical scroll to turns. Returns None for momentum events (fingers already lifted).
#[cfg_attr(not(target_os = "macos"), allow(dead_code))] // only the macOS input hook reads trackpad scroll
pub fn scroll_turns(continuous: bool, momentum: i64, line_delta: f64, point_delta: f64) -> Option<f64> {
    if momentum != 0 {
        return None;
    }
    Some(if continuous {
        points_to_turns(point_delta)
    } else {
        notches_to_turns(line_delta)
    })
}

pub const MILESTONE_STEP: u64 = 10_000;

/// Milestones passed when the key count goes from `prev` to `now`. Empty if it did not rise (e.g. day rollover).
pub fn crossed_milestones(prev: u64, now: u64) -> impl Iterator<Item = u64> {
    (prev / MILESTONE_STEP + 1..=now / MILESTONE_STEP).map(|k| k * MILESTONE_STEP)
}

/// Each hat that has to be earned, with the keys ever typed that open it and its title, ascending (look.ts NEEDS).
pub const UNLOCKS: [(&str, u64); 8] = [
    ("sprout", 10_000),
    ("egg", 50_000),
    ("tangerine", 100_000),
    ("beanie", 200_000),
    ("hardhat", 300_000),
    ("straw", 500_000),
    ("rubberduck", 700_000),
    ("crown", 1_000_000),
];

/// The hats that open as the keys ever typed go from `prev` to `now`.
pub fn opened(prev: u64, now: u64) -> Vec<&'static str> {
    let crossed = UNLOCKS.iter().filter(|(_, need)| prev < *need && *need <= now);
    crossed.map(|(hat, _)| *hat).collect()
}

pub fn group_thousands(n: u64) -> String {
    let s = n.to_string();
    s.as_bytes()
        .rchunks(3)
        .rev()
        .map(|c| std::str::from_utf8(c).unwrap())
        .collect::<Vec<_>>()
        .join(",")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn milestones_fire_once_per_crossing() {
        assert_eq!(crossed_milestones(9_999, 10_000).collect::<Vec<_>>(), vec![10_000]);
        assert_eq!(crossed_milestones(10_000, 10_000).count(), 0);
        assert_eq!(crossed_milestones(0, 9_999).count(), 0);
        assert_eq!(
            crossed_milestones(9_000, 31_000).collect::<Vec<_>>(),
            vec![10_000, 20_000, 30_000]
        );
        assert_eq!(crossed_milestones(20_000, 5_000).count(), 0); // day rollover
    }

    #[test]
    fn a_hat_opens_at_its_count_and_not_one_key_before() {
        assert!(opened(0, 9_999).is_empty());
        assert_eq!(opened(9_999, 10_000), ["sprout"]);
        assert!(opened(10_000, 10_000).is_empty());
        assert_eq!(opened(0, 250_000), ["sprout", "egg", "tangerine", "beanie"]);
        assert_eq!(opened(999_999, 5_000_000), ["crown"]);
    }

    #[test]
    fn key_codes_are_sorted_and_unique() {
        assert!(KEY_CODES.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn only_letters_split_by_input_language_and_the_total_does_not_change() {
        for c in 'A'..='Z' {
            let name = KEY_CODES[key_index(&format!("Key{c}")).unwrap()];
            assert_eq!(in_language(name, Some(false)), format!("Key{c}.en"));
            assert_eq!(in_language(name, Some(true)), format!("Key{c}.ko"));
            assert_eq!(in_language(name, None), name);
        }
        for name in ["Space", "Digit1", "Enter", "Semicolon"] {
            assert_eq!(in_language(name, Some(true)), name);
        }
        let p = Pending::default();
        for korean in [Some(true), Some(true), Some(false), None] {
            p.apply(InputEvent::Key(Some(in_language("KeyD", korean))));
        }
        let d = p.take();
        let n = |k| d.by_key.0[key_index(k).unwrap()];
        assert_eq!((d.keys, n("KeyD.ko"), n("KeyD.en"), n("KeyD")), (4, 2, 1, 1));
    }

    #[test]
    fn the_last_key_is_given_once_and_unranked_keys_leave_it() {
        let p = Pending::default();
        p.apply(InputEvent::Key(Some("Space")));
        p.apply(InputEvent::Key(Some("KeyD.ko")));
        p.apply(InputEvent::Key(None));
        assert_eq!(p.take_last(), Some("KeyD.ko"));
        assert_eq!(p.take_last(), None);
    }

    #[test]
    fn top_keys_ranks_ties_by_name_and_drops_zero() {
        let top = top_keys(
            vec![
                ("KeyB".to_string(), 5),
                ("Space".to_string(), 9),
                ("KeyA".to_string(), 5),
                ("Enter".to_string(), 0),
                ("KeyC".to_string(), 2),
                ("KeyD".to_string(), 1),
            ],
            false,
        );
        let names: Vec<_> = top.iter().map(|k| (k.key.as_str(), k.count)).collect();
        assert_eq!(names, vec![("Space", 9), ("KeyA", 5), ("KeyB", 5)]);
        assert_eq!(
            top_keys(vec![("KeyA".to_string(), 1), ("KeyA".to_string(), 2)], false)[0].count,
            3
        );
    }

    #[test]
    fn keys_with_one_name_on_screen_share_a_row() {
        let pairs = [
            ("Space", 10),
            ("KeyB", 9),
            ("KeyC", 8),
            ("ShiftLeft", 6),
            ("ShiftRight", 6),
            ("ControlRight", 1),
            ("KeyA", 4),
            ("KeyA.en", 5),
        ];
        let top = |english| -> Vec<(String, u64)> {
            top_keys(pairs.map(|(k, n)| (k.to_string(), n)), english)
                .into_iter()
                .map(|k| (k.key, k.count))
                .collect()
        };
        let named = |list: [(&str, u64); 3]| list.map(|(k, n)| (k.to_string(), n)).to_vec();
        // Neither Shift alone would make the top three.
        assert_eq!(top(false), named([("ShiftLeft", 12), ("Space", 10), ("KeyB", 9)]));
        assert_eq!(top(true), named([("ShiftLeft", 12), ("Space", 10), ("KeyA", 9)]));
    }

    #[test]
    fn pending_ranks_physical_keys_and_counts_unranked_keys_in_total() {
        let p = Pending::default();
        p.apply(InputEvent::Key(Some("KeyA")));
        p.apply(InputEvent::Key(None));
        let d = p.take();
        assert_eq!(d.keys, 2);
        assert_eq!(d.by_key.0[key_index("KeyA").unwrap()], 1);
        assert_eq!(d.by_key.0.iter().sum::<u64>(), 1);
    }

    #[test]
    fn apply_counts_each_kind_separately() {
        let p = Pending::default();
        p.apply(InputEvent::Key(None));
        p.apply(InputEvent::Key(None));
        p.apply(InputEvent::Click(Button::Left));
        p.apply(InputEvent::Click(Button::Right));
        p.apply(InputEvent::Click(Button::Middle));
        p.apply(InputEvent::Click(Button::Middle));
        let d = p.take();
        assert_eq!((d.keys, d.left, d.right, d.middle), (2, 1, 1, 2));
        assert!(p.take().is_empty());
    }

    #[test]
    fn mouse_move_accumulates_euclidean_distance() {
        let p = Pending::default();
        p.apply(InputEvent::MouseMove { dx: 3.0, dy: 4.0 });
        p.apply(InputEvent::MouseMove { dx: -3.0, dy: -4.0 });
        assert!((p.take().move_px - 10.0).abs() < 1e-9);
    }

    #[test]
    fn wheel_counts_both_directions_as_absolute_turns() {
        let p = Pending::default();
        p.apply(InputEvent::Wheel {
            turns: notches_to_turns(-24.0),
        });
        p.apply(InputEvent::Wheel {
            turns: notches_to_turns(24.0),
        });
        p.apply(InputEvent::Wheel {
            turns: notches_to_turns(-12.0),
        });
        assert!((p.take().wheel_turns - 2.5).abs() < 1e-6);
    }

    #[test]
    fn scroll_turns_excludes_momentum_and_splits_devices() {
        assert_eq!(scroll_turns(false, 0, 24.0, 0.0), Some(1.0));
        assert_eq!(scroll_turns(false, 0, -24.0, 0.0), Some(1.0));
        assert_eq!(scroll_turns(true, 0, 0.0, 960.0), Some(1.0)); // 960 pt = 24 notches at 40 pt
        assert_eq!(scroll_turns(true, 0, 0.0, -960.0), Some(1.0));
        assert_eq!(scroll_turns(true, 3, 0.0, 960.0), None); // momentum after the fingers lift
        assert_eq!(scroll_turns(false, 2, 24.0, 0.0), None);
    }

    #[test]
    fn put_back_restores_counts_after_failed_save() {
        let p = Pending::default();
        p.apply(InputEvent::Key(None));
        let d = p.take();
        p.apply(InputEvent::Key(None));
        p.put_back(&d);
        assert_eq!(p.peek().keys, 2);
    }

    #[test]
    fn summarize_sums_totals_and_buckets_hours() {
        let a = Delta {
            keys: 5,
            left: 1,
            ..Default::default()
        };
        let b = Delta {
            keys: 2,
            right: 3,
            move_px: 7.0,
            ..Default::default()
        };
        let s = summarize(&[(9, a), (9, b), (23, a)]);
        assert_eq!(s.total.keys, 12);
        assert_eq!(s.total.right, 3);
        assert_eq!(s.hourly[9], 5 + 1 + 2 + 3);
        assert_eq!(s.hourly[23], 6);
        assert_eq!(s.hourly[0], 0);
    }

    #[test]
    fn hour_keys_merges_pending_and_ranks_each_hour_alone() {
        let d = Delta {
            keys: 4,
            ..Default::default()
        };
        let pairs = [
            (9, "KeyA".to_string(), 1),
            (9, "KeyA".to_string(), 2),
            (10, "Space".to_string(), 5),
        ];
        let hours = hour_keys(&[(9, d), (9, d), (23, d)], &pairs, &[(9, 3)], false);
        assert_eq!(hours.len(), 24);
        assert_eq!((hours[9].keys, hours[9].unranked, hours[9].top[0].count), (8, 3, 3));
        assert_eq!(hours[10].top[0].key, "Space");
        assert_eq!((hours[23].keys, hours[23].top.len()), (4, 0));
        assert_eq!(hours[0], HourKeys::default());
    }

    #[test]
    fn px_to_meters_uses_96_dpi() {
        assert!((px_to_meters(96.0) - 0.0254).abs() < 1e-12);
    }
}
