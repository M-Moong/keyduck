//! Menu bar keyboard: pure pose rules plus the frame for each pose.
//! It works from the in-memory key counter only, so it also runs while every window is hidden.

use std::time::Duration;

const fn ms(n: u64) -> Duration {
    Duration::from_millis(n)
}

/// A key stays down for one step and up for one step, so at most 10 presses a second are shown.
const TAP_STEP: Duration = ms(50);
/// One breath is six steps long, about 3 s.
const BREATH_STEP: Duration = ms(480);
const BREATH: [u8; 6] = [0, 1, 2, 3, 2, 1];
const BLINK_EVERY: Duration = ms(4300);
const BLINK_FOR: Duration = ms(150);
const PANT_STEP: Duration = ms(120);
const WRECK_STEP: Duration = ms(280);
/// Same rules as the character on the dashboard (mood.ts). Tiredness counts in seconds of fast typing.
const FAST: f64 = 6.0;
const NORMAL: f64 = 3.0;
const PANT_AT: f64 = 10.0;
const WRECK_AT: f64 = 20.0;
const MAX_TIRED: f64 = 32.0;
const BREAK: Duration = ms(1500);
const PANT_AFTER: Duration = ms(700);
const WRECK_AFTER: Duration = ms(1000);
const PANT_FOR: Duration = Duration::from_secs(8);
const WRECK_FOR: Duration = Duration::from_secs(10);
/// How long the typing rate looks back.
const RATE_WINDOW: f64 = 0.5;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pose {
    /// Counting is paused: eyes closed.
    Paused,
    /// Reduce Motion is on: open eyes, no movement.
    Still,
    /// Idle: four heights, low to high.
    Breath(u8),
    Blink,
    /// One of four keys is down.
    Tap(u8),
    /// Out of breath after a long rush, tongue out.
    Pant(u8),
    /// Given up after a very long one: a smoking puddle.
    Wreck(u8),
}

/// All times are measured from one fixed start.
#[derive(Default)]
pub struct Keyboard {
    seen: Option<u64>,
    last: Duration,
    /// Presses not shown yet. At most one waits, so the keys rest as soon as the typing does.
    queue: u64,
    tap: Option<Duration>,
    key: u8,
    last_key: Option<Duration>,
    rate: f64,
    tired: f64,
    /// Since when it is out of breath, and whether it has given up completely.
    out: Option<(Duration, bool)>,
}

impl Keyboard {
    /// `typed` is the number of keys pressed since launch. Returns the pose and how long it may be shown at most.
    pub fn step(&mut self, now: Duration, typed: u64, running: bool, reduce_motion: bool) -> (Pose, Duration) {
        let new = typed - self.seen.replace(typed).unwrap_or(typed);
        let dt = now - self.last;
        self.last = now;
        if !running || reduce_motion {
            *self = Keyboard { seen: self.seen, last: now, ..Default::default() };
            return (if running { Pose::Still } else { Pose::Paused }, ms(250));
        }

        self.tire(now, dt, new);
        if new > 0 {
            self.last_key = Some(now);
            self.out = None;
            self.queue = (self.queue + new).min(2);
        }
        if self.tap.is_some_and(|t| now - t >= TAP_STEP * 2) {
            self.tap = None;
        }
        if self.tap.is_none() && self.queue > 0 {
            self.queue -= 1;
            self.key = (self.key + 1) % 4;
            self.tap = Some(now);
        }

        if let Some(start) = self.tap {
            let down = now - start < TAP_STEP;
            return (if down { Pose::Tap(self.key) } else { Pose::Breath(1) }, TAP_STEP);
        }
        if let Some((start, wreck)) = self.out {
            let t = now - start;
            if t < if wreck { WRECK_FOR } else { PANT_FOR } {
                return if wreck {
                    (Pose::Wreck(nth(t, WRECK_STEP, 4) as u8), ms(70))
                } else {
                    (Pose::Pant(nth(t, PANT_STEP, 4) as u8), ms(60))
                };
            }
            self.out = None;
            self.tired = 0.0;
        }
        let idle = now - self.last_key.unwrap_or_default();
        if idle.as_millis() % BLINK_EVERY.as_millis() >= (BLINK_EVERY - BLINK_FOR).as_millis() {
            return (Pose::Blink, ms(100));
        }
        (Pose::Breath(BREATH[(nth(idle, BREATH_STEP, 6) + 1) % 6]), ms(if idle < ms(1000) { 50 } else { 100 }))
    }

    fn tire(&mut self, now: Duration, dt: Duration, new: u64) {
        let dt_s = dt.as_secs_f64();
        if dt_s > 0.0 {
            let keep = (-dt_s / RATE_WINDOW).exp();
            self.rate = self.rate * keep + new as f64 / dt_s * (1.0 - keep);
        }
        let Some(quiet) = self.last_key.map(|t| now - t) else { return };
        let effort = if quiet > BREAK {
            -1.0
        } else if quiet > ms(500) {
            0.0
        } else if self.rate > FAST {
            1.0
        } else if self.rate > NORMAL {
            0.5
        } else {
            0.0
        };
        self.tired = (self.tired + effort * dt_s).clamp(0.0, MAX_TIRED);
        if new == 0 && self.out.is_none() {
            let wreck = self.tired >= WRECK_AT;
            if quiet >= if wreck { WRECK_AFTER } else { PANT_AFTER } && self.tired >= PANT_AT {
                self.out = Some((now, wreck));
            }
        }
    }
}

fn nth(t: Duration, step: Duration, of: u128) -> usize {
    (t.as_millis() / step.as_millis() % of) as usize
}

#[cfg(target_os = "macos")]
macro_rules! png {
    ($name:literal) => {
        include_bytes!(concat!("../icons/tray/mac/", $name, ".png"))
    };
}
#[cfg(not(target_os = "macos"))]
macro_rules! png {
    ($name:literal) => {
        include_bytes!(concat!("../icons/tray/win/", $name, ".png"))
    };
}

pub fn frame(pose: Pose) -> &'static [u8] {
    match pose {
        Pose::Paused => png!("paused"),
        Pose::Still => png!("breath1"),
        Pose::Breath(0) => png!("breath0"),
        Pose::Breath(1) => png!("breath1"),
        Pose::Breath(2) => png!("breath2"),
        Pose::Breath(_) => png!("breath3"),
        Pose::Blink => png!("blink"),
        Pose::Tap(0) => png!("tap0"),
        Pose::Tap(1) => png!("tap1"),
        Pose::Tap(2) => png!("tap2"),
        Pose::Tap(_) => png!("tap3"),
        Pose::Pant(0) => png!("pant0"),
        Pose::Pant(1) => png!("pant1"),
        Pose::Pant(2) => png!("pant2"),
        Pose::Pant(_) => png!("pant3"),
        Pose::Wreck(0) => png!("wreck0"),
        Pose::Wreck(1) => png!("wreck1"),
        Pose::Wreck(2) => png!("wreck2"),
        Pose::Wreck(_) => png!("wreck3"),
    }
}

/// macOS Reduce Motion (System Settings > Accessibility > Display). Read every 2 s.
#[cfg(target_os = "macos")]
pub fn reduce_motion() -> bool {
    use objc2_app_kit::NSWorkspace;
    NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
}

/// Windows has no per-process Reduce Motion flag; the keyboard always animates there.
#[cfg(not(target_os = "macos"))]
pub fn reduce_motion() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Runs a keyboard from `from` to `to` ms, as the app does, with `typed(ms)` keys so far. Returns (ms, pose).
    fn run(k: &mut Keyboard, from: u64, to: u64, typed: impl Fn(u64) -> u64) -> Vec<(u64, Pose)> {
        let mut out = Vec::new();
        let mut t = from;
        while t < to {
            let (pose, wait) = k.step(ms(t), typed(t), true, false);
            out.push((t, pose));
            t += wait.as_millis() as u64;
        }
        out
    }
    fn changes(frames: &[(u64, Pose)]) -> usize {
        frames.windows(2).filter(|w| w[0].1 != w[1].1).count()
    }
    fn taps(frames: &[(u64, Pose)]) -> usize {
        let mut last = Pose::Still;
        frames.iter().filter(|(_, p)| std::mem::replace(&mut last, *p) != *p && matches!(p, Pose::Tap(_))).count()
    }

    #[test]
    fn paused_closes_eyes_whatever_else() {
        let mut k = Keyboard::default();
        assert_eq!(k.step(ms(0), 0, false, false).0, Pose::Paused);
        assert_eq!(k.step(ms(100), 9, false, true).0, Pose::Paused);
        // Keys from before the pause do not play after it.
        assert!(matches!(k.step(ms(200), 9, true, false).0, Pose::Breath(_)));
    }

    #[test]
    fn reduced_motion_holds_still_while_typing() {
        let mut k = Keyboard::default();
        for i in 0..40 {
            assert_eq!(k.step(ms(i * 50), i, true, true).0, Pose::Still);
        }
    }

    #[test]
    fn idle_breathes_slowly() {
        let frames = run(&mut Keyboard::default(), 0, 12_000, |_| 0);
        assert!(frames.iter().all(|(_, p)| matches!(p, Pose::Breath(_) | Pose::Blink)));
        assert!(frames.iter().any(|(_, p)| *p == Pose::Breath(0)) && frames.iter().any(|(_, p)| *p == Pose::Breath(3)));
        let n = changes(&frames);
        assert!((20..=32).contains(&n), "{n} changes in 12 s");
    }

    #[test]
    fn each_key_is_one_press_up_to_ten_a_second() {
        let mut k = Keyboard::default();
        run(&mut k, 0, 1000, |_| 0);
        assert_eq!(taps(&run(&mut k, 1000, 6000, |t| (t - 1000) / 200)), 24); // 5 a second
        let mut k = Keyboard::default();
        let fast = taps(&run(&mut k, 0, 3000, |t| t / 40)); // 25 a second
        assert!((28..=30).contains(&fast), "{fast} presses in 3 s");
    }

    #[test]
    fn rests_as_soon_as_typing_stops() {
        let mut k = Keyboard::default();
        run(&mut k, 0, 3000, |t| t / 40);
        let after = run(&mut k, 3000, 5000, |_| 75);
        let last_tap = after.iter().filter(|(_, p)| matches!(p, Pose::Tap(_))).map(|(t, _)| *t).max().unwrap_or(0);
        assert!(last_tap < 3300, "still pressing at {last_tap}");
    }

    #[test]
    fn pants_after_a_long_rush_until_it_has_calmed_down() {
        let mut k = Keyboard::default();
        run(&mut k, 0, 12_000, |t| t / 100);
        let after = run(&mut k, 12_000, 24_000, |_| 120);
        let pant: Vec<u64> = after.iter().filter(|(_, p)| matches!(p, Pose::Pant(_))).map(|(t, _)| *t).collect();
        assert!((12_600..13_000).contains(&pant[0]), "starts at {}", pant[0]);
        assert!((20_400..21_000).contains(pant.last().unwrap()), "ends at {:?}", pant.last());
    }

    #[test]
    fn typing_ends_the_panting_at_once() {
        let mut k = Keyboard::default();
        run(&mut k, 0, 12_000, |t| t / 100);
        assert!(matches!(run(&mut k, 12_000, 14_000, |_| 120).last().unwrap().1, Pose::Pant(_)));
        assert!(matches!(k.step(ms(14_000), 121, true, false).0, Pose::Tap(_)));
        assert!(run(&mut k, 14_050, 14_600, |_| 121).iter().all(|(_, p)| !matches!(p, Pose::Pant(_))));
    }

    #[test]
    fn gives_up_after_a_very_long_rush_and_one_key_ends_it() {
        // Fast for 23 s, or ordinary typing at 5 keys a second for 46 s.
        for (until, gap) in [(23_000, 100), (46_000, 200)] {
            let mut k = Keyboard::default();
            run(&mut k, 0, until, |t| t / gap);
            let typed = until / gap;
            let after = run(&mut k, until, until + 4000, |_| typed);
            assert!(after.iter().all(|(_, p)| !matches!(p, Pose::Pant(_))));
            assert!(matches!(after.last().unwrap().1, Pose::Wreck(_)), "{:?} after {until} ms", after.last());
            assert!(matches!(k.step(ms(until + 4000), typed + 1, true, false).0, Pose::Tap(_)));
            // Left alone it recovers.
            let end = run(&mut k, until + 4050, until + 22_000, |_| typed + 1);
            assert!(matches!(end.last().unwrap().1, Pose::Breath(_) | Pose::Blink));
        }
    }

    #[test]
    fn short_or_slow_typing_does_not_tire() {
        for (until, gap) in [(6_000, 100), (30_000, 400)] {
            let mut k = Keyboard::default();
            run(&mut k, 0, until, |t| t / gap);
            let after = run(&mut k, until, until + 5000, |_| until / gap);
            assert!(after.iter().all(|(_, p)| !matches!(p, Pose::Pant(_))), "pants after {until} ms, one key per {gap} ms");
        }
    }

    #[test]
    fn every_pose_has_a_frame() {
        let many = (0..4).flat_map(|i| [Pose::Breath(i), Pose::Tap(i), Pose::Pant(i), Pose::Wreck(i)]);
        for p in many.chain([Pose::Paused, Pose::Still, Pose::Blink]) {
            assert!(frame(p).starts_with(b"\x89PNG"));
        }
    }
}
