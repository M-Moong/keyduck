//! Pure counting and aggregation. Stores counts only, never which key was pressed.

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
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Delta {
    pub keys: u64,
    pub left: u64,
    pub right: u64,
    pub middle: u64,
    pub move_px: f64,
}

impl Delta {
    pub fn apply(&mut self, ev: InputEvent) {
        match ev {
            InputEvent::Key => self.keys += 1,
            InputEvent::Click(Button::Left) => self.left += 1,
            InputEvent::Click(Button::Right) => self.right += 1,
            InputEvent::Click(Button::Middle) => self.middle += 1,
            InputEvent::MouseMove { dx, dy } => self.move_px += (dx * dx + dy * dy).sqrt(),
        }
    }

    pub fn merge(&mut self, other: &Delta) {
        self.keys += other.keys;
        self.left += other.left;
        self.right += other.right;
        self.middle += other.middle;
        self.move_px += other.move_px;
    }

    pub fn is_empty(&self) -> bool {
        *self == Delta::default()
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
}

impl From<&Delta> for DashboardTotals {
    fn from(d: &Delta) -> Self {
        DashboardTotals {
            keys: d.keys,
            left_clicks: d.left,
            right_clicks: d.right,
            middle_clicks: d.middle,
            move_m: px_to_meters(d.move_px),
        }
    }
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
        let mut d = Delta::default();
        d.apply(InputEvent::Key);
        d.apply(InputEvent::Key);
        d.apply(InputEvent::Click(Button::Left));
        d.apply(InputEvent::Click(Button::Right));
        d.apply(InputEvent::Click(Button::Middle));
        d.apply(InputEvent::Click(Button::Middle));
        assert_eq!((d.keys, d.left, d.right, d.middle), (2, 1, 1, 2));
    }

    #[test]
    fn mouse_move_accumulates_euclidean_distance() {
        let mut d = Delta::default();
        d.apply(InputEvent::MouseMove { dx: 3.0, dy: 4.0 });
        d.apply(InputEvent::MouseMove { dx: -3.0, dy: -4.0 });
        assert!((d.move_px - 10.0).abs() < 1e-9);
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
