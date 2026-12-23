//! The rage gauge: fills with keys, drains with time, and ends in a blow-up or a collapse: lying down for a rest.
//! The only place that decides this; the dashboard and the menu bar both show what it says.

use std::collections::VecDeque;
use std::time::Duration;

use serde::Serialize;

pub const FULL: f64 = 500.0;
/// From here the ending is settled, and the character shows it coming.
const BRINK: f64 = FULL * 0.95;
const DRAIN: f64 = 1.0; // a second
pub const REST: Duration = Duration::from_secs(10);
/// Filled at this many keys a second or more over the last `WINDOW`: a blow-up. Slower: worn out.
const BURST: f64 = 6.0;
const WINDOW: Duration = Duration::from_secs(20);
/// Ways of going down (`care` picks one; rest.ts COLLAPSES).
pub const WAYS: u8 = 6;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Rest {
    pub boom: bool,
    pub care: u8,
    #[serde(skip)]
    start: Duration,
}

/// How it will go down. A blow-up: `care` 0 charred, 1 a balloon, by turns. Else the way of the collapse.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Fate {
    pub boom: bool,
    pub care: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct View {
    /// Percent of full.
    pub heat: u8,
    pub rest: Option<Rest>,
    /// Milliseconds of rest left.
    pub left: u64,
    /// Settled once the gauge is past `BRINK`, gone when it cools below it again.
    pub next: Option<Fate>,
}

/// All times are measured from one fixed start.
#[derive(Default)]
pub struct Rage {
    gauge: f64,
    last: Duration,
    seen: Option<u64>,
    recent: VecDeque<(Duration, u64)>,
    rest: Option<Rest>,
    next: Option<Fate>,
    /// The last collapse.
    care: Option<u8>,
    /// The next blow-up is the balloon.
    balloon: bool,
}

impl Rage {
    /// `typed` is the number of keys pressed since launch. True when the gauge has just filled.
    pub fn step(&mut self, now: Duration, typed: u64, running: bool) -> bool {
        let new = typed.saturating_sub(self.seen.replace(typed).unwrap_or(typed));
        let dt = now.saturating_sub(self.last).as_secs_f64();
        self.last = now;
        if let Some(r) = self.rest {
            if now.saturating_sub(r.start) >= REST {
                self.rest = None;
            }
            return false;
        }
        self.gauge = (self.gauge - dt * DRAIN).max(0.0);
        // A second of cooling below it, so that a key at the very edge does not pick anew each time.
        if self.gauge < BRINK - DRAIN {
            self.next = None;
        }
        if !running || new == 0 {
            return false;
        }
        self.gauge += new as f64;
        self.recent.push_back((now, new));
        while self.recent.front().is_some_and(|(t, _)| now - *t > WINDOW) {
            self.recent.pop_front();
        }
        if self.gauge < BRINK {
            return false;
        }
        let fate = match self.next {
            Some(fate) => fate,
            None => *self.next.insert(self.pick(typed)),
        };
        if self.gauge < FULL {
            return false;
        }
        if fate.boom {
            self.balloon = !self.balloon;
        } else {
            self.care = Some(fate.care);
        }
        self.rest = Some(Rest {
            boom: fate.boom,
            care: fate.care,
            start: now,
        });
        self.next = None;
        self.gauge = 0.0;
        self.recent.clear();
        true
    }

    fn pick(&self, typed: u64) -> Fate {
        let rate = self.recent.iter().map(|(_, n)| n).sum::<u64>() as f64 / WINDOW.as_secs_f64();
        let boom = rate >= BURST;
        let care = match self.care {
            _ if boom => u8::from(self.balloon),
            // Any way but the last one.
            Some(last) => (last + 1 + (typed % u64::from(WAYS - 1)) as u8) % WAYS,
            None => (typed % u64::from(WAYS)) as u8,
        };
        Fate { boom, care }
    }

    pub fn resting(&self) -> bool {
        self.rest.is_some()
    }

    pub fn view(&self, now: Duration) -> View {
        let left = self
            .rest
            .map_or(Duration::ZERO, |r| REST.saturating_sub(now.saturating_sub(r.start)));
        View {
            heat: (self.gauge / FULL * 100.0) as u8,
            rest: self.rest,
            left: left.as_millis() as u64,
            next: self.next,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ms(n: u64) -> Duration {
        Duration::from_millis(n)
    }
    /// Types `rate` keys a second from `from` ms until it blows or `for_ms` is over. Returns the time of the blow.
    fn type_at(r: &mut Rage, typed: &mut u64, from: u64, for_ms: u64, rate: u64) -> Option<u64> {
        let first = *typed;
        for t in (from..=from + for_ms).step_by(100) {
            *typed = first + (t - from) * rate / 1000;
            if r.step(ms(t), *typed, true) {
                return Some(t);
            }
        }
        None
    }

    #[test]
    fn fills_by_one_a_key_and_drains_by_one_a_second() {
        let mut r = Rage::default();
        r.step(ms(0), 0, true);
        r.step(ms(0), 250, true);
        assert_eq!(r.view(ms(0)).heat, 50);
        r.step(ms(100_000), 250, true);
        assert_eq!(r.view(ms(100_000)).heat, 30);
        r.step(ms(900_000), 250, true);
        assert_eq!(r.view(ms(900_000)).heat, 0);
    }

    #[test]
    fn a_rush_blows_up_and_steady_work_wears_out() {
        for (rate, boom) in [(10, true), (7, true), (4, false), (2, false)] {
            let mut r = Rage::default();
            assert!(
                type_at(&mut r, &mut 0, 0, 600_000, rate).is_some(),
                "{rate} a second never filled"
            );
            assert_eq!(r.rest.unwrap().boom, boom, "{rate} a second");
        }
        // Slower than it drains: never.
        let mut r = Rage::default();
        assert_eq!(type_at(&mut r, &mut 0, 0, 1_200_000, 1), None);
    }

    #[test]
    fn rests_ten_seconds_without_filling_then_starts_from_zero() {
        let mut r = Rage::default();
        let mut typed = 0;
        let at = type_at(&mut r, &mut typed, 0, 600_000, 10).unwrap();
        assert!(!r.step(ms(at + 9_900), typed + 900, true));
        let v = r.view(ms(at + 9_900));
        assert_eq!((v.heat, v.left), (0, 100));
        r.step(ms(at + 10_000), typed + 900, true);
        assert!(!r.resting());
        assert_eq!(r.view(ms(at + 10_000)).heat, 0);
        r.step(ms(at + 10_000), typed + 950, true);
        assert_eq!(r.view(ms(at + 10_000)).heat, 10);
    }

    #[test]
    fn only_typed_keys_move_the_gauge() {
        let mut r = Rage::default();
        r.step(ms(0), 100, true);
        r.step(ms(1000), 200, true);
        assert_eq!(r.view(ms(1000)).heat, 20);
        // Hits and pats are not keys: with the key count where it was, the gauge only drains.
        r.step(ms(11_000), 200, true);
        assert_eq!(r.view(ms(11_000)).heat, 18);
    }

    #[test]
    fn the_same_care_never_comes_twice_in_a_row() {
        let mut r = Rage::default();
        let (mut t, mut typed, mut last, mut seen) = (0, 0, None, [false; WAYS as usize]);
        for i in 0..200u64 {
            r.step(ms(t), typed, true);
            // Slowly from nothing: no rush.
            typed += i % 13;
            t = type_at(&mut r, &mut typed, t + 100, 600_000, 3).unwrap();
            let rest = r.rest.unwrap();
            assert!(!rest.boom);
            assert_ne!(Some(rest.care), last);
            seen[rest.care as usize] = true;
            last = Some(rest.care);
            t += 10_000;
        }
        assert_eq!(seen, [true; WAYS as usize]);
    }

    #[test]
    fn the_ending_is_settled_at_95_percent_and_is_the_one_that_comes() {
        for rate in [3, 10] {
            let mut r = Rage::default();
            r.step(ms(0), 0, true);
            r.step(ms(0), 474, true);
            assert_eq!(r.view(ms(0)).next, None);
            // The pace up to here decides, not what comes after.
            let slow = rate < 6;
            r.recent.clear();
            r.recent.push_back((ms(0), if slow { 20 } else { 200 }));
            r.step(ms(0), 475, true);
            let next = r.view(ms(0)).next.unwrap();
            assert_eq!((r.view(ms(0)).heat, next.boom), (95, !slow));
            assert!(r.step(ms(0), 500, true));
            let rest = r.rest.unwrap();
            assert_eq!((rest.boom, rest.care, r.view(ms(0)).next), (next.boom, next.care, None));
        }
    }

    #[test]
    fn cooling_below_95_percent_drops_the_ending_and_the_next_crossing_picks_anew() {
        let mut r = Rage::default();
        r.step(ms(0), 0, true);
        r.step(ms(0), 480, true);
        let first = r.view(ms(0)).next.unwrap();
        r.step(ms(5_000), 480, true);
        assert_eq!(r.view(ms(5_000)).next, Some(first));
        r.step(ms(7_000), 480, true);
        assert_eq!(r.view(ms(7_000)).next, None);
        // 450 + 25, and slowly by now: the pace is read again.
        r.step(ms(30_000), 480, true);
        r.step(ms(30_000), 505, true);
        assert!(!r.resting() && r.view(ms(30_000)).next.is_some_and(|f| !f.boom));
        assert!(first.boom);
    }

    #[test]
    fn blow_ups_take_turns_between_charred_and_the_balloon() {
        let mut r = Rage::default();
        r.step(ms(0), 0, true);
        for i in 0..6u64 {
            let t = i * 30_000;
            r.step(ms(t), i * 500, true);
            assert!(r.step(ms(t), (i + 1) * 500, true));
            let rest = r.rest.unwrap();
            assert_eq!((rest.boom, rest.care), (true, (i % 2) as u8));
        }
    }
}
