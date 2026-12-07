//! Pure counting and aggregation. Stores counts only, never which key was pressed.

use std::sync::atomic::{AtomicU64, Ordering};

use serde::Serialize;

#[derive(Clone, Copy, Debug)]
pub enum Button {
    Left,
    Right,
    Middle,
}

#[derive(Clone, Copy, Debug)]
pub enum InputEvent {
    Key,
    Click(Button),
    MouseMove { dx: f64, dy: f64 },
    /// Wheel movement already converted to turns, always >= 0.
    Wheel { turns: f64 },
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Delta {
    pub keys: u64,
    pub left: u64,
    pub right: u64,
    pub middle: u64,
    pub move_px: f64,
    pub wheel_turns: f64,
}

impl Delta {
    pub fn merge(&mut self, other: &Delta) {
        self.keys += other.keys;
        self.left += other.left;
        self.right += other.right;
        self.middle += other.middle;
        self.move_px += other.move_px;
        self.wheel_turns += other.wheel_turns;
    }

    pub fn is_empty(&self) -> bool {
        *self == Delta::default()
    }
}

/// Counts waiting to be saved. Lock-free so the input callback never waits on the database.
/// Mouse distance is kept in micro-pixels so it can live in an integer atomic.
#[derive(Default)]
pub struct Pending {
    keys: AtomicU64,
    left: AtomicU64,
    right: AtomicU64,
    middle: AtomicU64,
    move_micro: AtomicU64,
    wheel_micro: AtomicU64,
}

impl Pending {
    pub fn apply(&self, ev: InputEvent) {
        let r = Ordering::Relaxed;
        match ev {
            InputEvent::Key => self.keys.fetch_add(1, r),
            InputEvent::Click(Button::Left) => self.left.fetch_add(1, r),
            InputEvent::Click(Button::Right) => self.right.fetch_add(1, r),
            InputEvent::Click(Button::Middle) => self.middle.fetch_add(1, r),
            InputEvent::MouseMove { dx, dy } => self.move_micro.fetch_add((dx.hypot(dy) * 1e6) as u64, r),
            InputEvent::Wheel { turns } => self.wheel_micro.fetch_add((turns * 1e6) as u64, r),
        };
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
pub fn points_to_turns(points: f64) -> f64 {
    points.abs() / 40.0 / NOTCHES_PER_TURN
}

/// Vertical scroll to turns. Returns None for momentum events (fingers already lifted).
pub fn scroll_turns(continuous: bool, momentum: i64, line_delta: f64, point_delta: f64) -> Option<f64> {
    if momentum != 0 {
        return None;
    }
    Some(if continuous { points_to_turns(point_delta) } else { notches_to_turns(line_delta) })
}

pub const MILESTONE_STEP: u64 = 10_000;

/// Milestones passed when the key count goes from `prev` to `now`. Empty if it did not rise (e.g. day rollover).
pub fn crossed_milestones(prev: u64, now: u64) -> impl Iterator<Item = u64> {
    (prev / MILESTONE_STEP + 1..=now / MILESTONE_STEP).map(|k| k * MILESTONE_STEP)
}

pub fn milestone_message(lang: &str, keys: u64) -> String {
    let n = group_thousands(keys);
    if lang == "ko" {
        format!("키보드 {n}타 돌파!")
    } else {
        format!("{n} keystrokes!")
    }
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
        assert_eq!(crossed_milestones(9_000, 31_000).collect::<Vec<_>>(), vec![10_000, 20_000, 30_000]);
        assert_eq!(crossed_milestones(20_000, 5_000).count(), 0); // day rollover
    }

    #[test]
    fn milestone_message_per_language() {
        assert_eq!(milestone_message("ko", 10_000), "키보드 10,000타 돌파!");
        assert_eq!(milestone_message("en", 1_230_000), "1,230,000 keystrokes!");
    }

    #[test]
    fn apply_counts_each_kind_separately() {
        let p = Pending::default();
        p.apply(InputEvent::Key);
        p.apply(InputEvent::Key);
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
        p.apply(InputEvent::Wheel { turns: notches_to_turns(-24.0) });
        p.apply(InputEvent::Wheel { turns: notches_to_turns(24.0) });
        p.apply(InputEvent::Wheel { turns: notches_to_turns(-12.0) });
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
        p.apply(InputEvent::Key);
        let d = p.take();
        p.apply(InputEvent::Key);
        p.put_back(&d);
        assert_eq!(p.peek().keys, 2);
    }

    #[test]
    fn summarize_sums_totals_and_buckets_hours() {
        let a = Delta { keys: 5, left: 1, ..Default::default() };
        let b = Delta { keys: 2, right: 3, move_px: 7.0, ..Default::default() };
        let s = summarize(&[(9, a), (9, b), (23, a)]);
        assert_eq!(s.total.keys, 12);
        assert_eq!(s.total.right, 3);
        assert_eq!(s.hourly[9], 5 + 1 + 2 + 3);
        assert_eq!(s.hourly[23], 6);
        assert_eq!(s.hourly[0], 0);
    }

    #[test]
    fn px_to_meters_uses_96_dpi() {
        assert!((px_to_meters(96.0) - 0.0254).abs() < 1e-12);
    }
}
