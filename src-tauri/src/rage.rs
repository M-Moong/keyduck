//! The rage gauge: fills with keys, drains with time, and ends in a blow-up or a collapse followed by a rest.
//! The only place that decides this; the dashboard and the menu bar both show what it says.

use std::collections::VecDeque;
use std::time::Duration;

use serde::Serialize;

pub const FULL: f64 = 500.0;
const DRAIN: f64 = 1.0; // a second
pub const REST: Duration = Duration::from_secs(20);
/// A pat takes 20% off, at most this often.
const PET: f64 = FULL * 0.2;
const PET_EVERY: Duration = Duration::from_secs(10);
/// Filled at this many keys a second or more over the last `WINDOW`: a blow-up. Slower: worn out.
const BURST: f64 = 6.0;
const WINDOW: Duration = Duration::from_secs(20);
/// Ways of looking after itself, and every which blow of a day goes to the doctor instead.
pub const CARES: u8 = 10;
const VISIT_EVERY: u64 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Rest {
    pub boom: bool,
    pub care: u8,
    pub hospital: bool,
    #[serde(skip)]
    start: Duration,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct View {
    /// Percent of full.
    pub heat: u8,
    pub rest: Option<Rest>,
    /// Milliseconds of rest left.
    pub left: u64,
}

/// All times are measured from one fixed start.
#[derive(Default)]
pub struct Rage {
    gauge: f64,
    last: Duration,
    seen: Option<u64>,
    recent: VecDeque<(Duration, u64)>,
    rest: Option<Rest>,
    petted: Option<Duration>,
    care: Option<u8>,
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
        if !running || new == 0 {
            return false;
        }
        self.gauge += new as f64;
        self.recent.push_back((now, new));
        while self.recent.front().is_some_and(|(t, _)| now - *t > WINDOW) {
            self.recent.pop_front();
        }
        if self.gauge < FULL {
            return false;
        }
        let rate = self.recent.iter().map(|(_, n)| n).sum::<u64>() as f64 / WINDOW.as_secs_f64();
        // Any care but the last one.
        let care = match self.care {
            Some(last) => (last + 1 + (typed % u64::from(CARES - 1)) as u8) % CARES,
            None => (typed % u64::from(CARES)) as u8,
        };
        self.care = Some(care);
        self.rest = Some(Rest { boom: rate >= BURST, care, hospital: false, start: now });
        self.gauge = 0.0;
        self.recent.clear();
        true
    }

    /// `nth` blow of the day, this one included.
    pub fn counted(&mut self, nth: u64) -> Option<Rest> {
        if let Some(r) = &mut self.rest {
            r.hospital = nth > 0 && nth % VISIT_EVERY == 0;
        }
        self.rest
    }

    pub fn resting(&self) -> bool {
        self.rest.is_some()
    }

    pub fn pet(&mut self, now: Duration) {
        if self.rest.is_none() && !self.petted.is_some_and(|t| now - t < PET_EVERY) {
            self.petted = Some(now);
            self.gauge = (self.gauge - PET).max(0.0);
        }
    }

    pub fn view(&self, now: Duration) -> View {
        let left = self.rest.map_or(Duration::ZERO, |r| REST.saturating_sub(now.saturating_sub(r.start)));
        View { heat: (self.gauge / FULL * 100.0) as u8, rest: self.rest, left: left.as_millis() as u64 }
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
            assert!(type_at(&mut r, &mut 0, 0, 600_000, rate).is_some(), "{rate} a second never filled");
            assert_eq!(r.rest.unwrap().boom, boom, "{rate} a second");
        }
        // Slower than it drains: never.
        let mut r = Rage::default();
        assert_eq!(type_at(&mut r, &mut 0, 0, 1_200_000, 1), None);
    }

    #[test]
    fn rests_twenty_seconds_without_filling_then_starts_from_zero() {
        let mut r = Rage::default();
        let mut typed = 0;
        let at = type_at(&mut r, &mut typed, 0, 600_000, 10).unwrap();
        assert!(!r.step(ms(at + 19_900), typed + 900, true));
        let v = r.view(ms(at + 19_900));
        assert_eq!((v.heat, v.left), (0, 100));
        r.step(ms(at + 20_000), typed + 900, true);
        assert!(!r.resting());
        assert_eq!(r.view(ms(at + 20_000)).heat, 0);
        r.step(ms(at + 20_000), typed + 950, true);
        assert_eq!(r.view(ms(at + 20_000)).heat, 10);
    }

    #[test]
    fn every_third_blow_of_a_day_goes_to_the_doctor() {
        let mut r = Rage::default();
        r.step(ms(0), 0, true);
        assert!(r.step(ms(1), 500, true));
        for (nth, hospital) in [(1, false), (2, false), (3, true), (4, false), (6, true), (9, true)] {
            assert_eq!(r.counted(nth).unwrap().hospital, hospital, "blow {nth}");
        }
    }

    #[test]
    fn the_same_care_never_comes_twice_in_a_row() {
        let mut r = Rage::default();
        r.step(ms(0), 0, true);
        let (mut typed, mut last, mut seen) = (0, None, [false; CARES as usize]);
        for i in 0..200u64 {
            let t = i * 30_000;
            r.step(ms(t), typed, true);
            typed += 500 + i % 13;
            assert!(r.step(ms(t + 1), typed, true));
            let care = r.rest.unwrap().care;
            assert_ne!(Some(care), last);
            seen[care as usize] = true;
            last = Some(care);
        }
        assert_eq!(seen, [true; CARES as usize]);
    }

    #[test]
    fn a_pat_takes_a_fifth_off_once_in_ten_seconds() {
        let mut r = Rage::default();
        r.step(ms(0), 0, true);
        r.step(ms(0), 400, true);
        r.pet(ms(0));
        r.pet(ms(5_000));
        assert_eq!(r.view(ms(0)).heat, 60);
        r.pet(ms(10_000));
        assert_eq!(r.view(ms(0)).heat, 40);
    }
}
