//! Menu bar keyboard: pure pose rules plus the frame for each pose.
//! It works from the in-memory key counter only, so it also runs while every window is hidden.

use std::collections::VecDeque;
use std::time::Duration;

use crate::rage::{View, REST};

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
const BOOM_STEP: Duration = ms(140);
/// The blow-up itself; after it comes the rest.
const BOOM_FOR: Duration = ms(1200);
/// Stopped while this hot (percent), it pants instead of breathing. Same steps as on the dashboard (mood.ts).
const WARM: u8 = 30;
const HOT: u8 = 60;
const BOILING: u8 = 85;
/// Presses within this window set how big the bounce is: from SLOW one pair of keys, from FAST higher still.
const SPEED_WINDOW: Duration = ms(1000);
const SLOW: usize = 4;
const FAST: usize = 9;
const PANT_AFTER: Duration = ms(700);

/// 0 to 3: how red the keyboard is.
pub fn level(heat: u8) -> u8 {
    [WARM, HOT, BOILING].iter().filter(|at| heat >= **at).count() as u8
}

/// Turns the dark parts of a frame red; the light keys of the coloured Windows frames stay.
pub fn redden(rgba: &mut [u8], level: u8) {
    let to: [u8; 3] = match level {
        1 => [214, 112, 70],
        2 => [229, 78, 48],
        _ => [240, 30, 30],
    };
    for p in rgba.as_chunks_mut::<4>().0 {
        if u32::from(p[0]) + u32::from(p[1]) + u32::from(p[2]) < 480 {
            p[..3].copy_from_slice(&to);
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pose {
    /// Counting is paused: eyes closed.
    Paused,
    /// Reduce Motion is on: open eyes, no movement.
    Still,
    /// Idle: four heights, low to high.
    Breath(u8),
    Blink,
    /// Keys are down (0 to 3 one key, 4 and 5 two keys) and the whole keyboard is lifted by `.1` steps.
    Tap(u8, u8),
    /// Keys just came back up and the keyboard bounces `.0` steps high.
    Hop(u8),
    /// Out of breath: stopped while hot. Tongue out.
    Pant(u8),
    /// Resting after a full gauge: a smoking puddle.
    Wreck(u8),
    /// The gauge filled in a rush.
    Boom(u8),
}

/// All times are measured from one fixed start.
#[derive(Default)]
pub struct Keyboard {
    seen: Option<u64>,
    /// Presses not shown yet. At most one waits, so the keys rest as soon as the typing does.
    queue: u64,
    tap: Option<Duration>,
    key: u8,
    last_key: Option<Duration>,
    /// When the last presses came, for the last second: the faster the typing, the bigger the bounce.
    recent: VecDeque<Duration>,
}

impl Keyboard {
    /// `typed` is the number of keys pressed since launch. Returns the pose and how long it may be shown at most.
    pub fn step(
        &mut self,
        now: Duration,
        typed: u64,
        running: bool,
        reduce_motion: bool,
        rage: &View,
    ) -> (Pose, Duration) {
        let new = typed - self.seen.replace(typed).unwrap_or(typed);
        if !running || reduce_motion {
            *self = Keyboard {
                seen: self.seen,
                ..Default::default()
            };
            let pose = match (running, rage.rest) {
                (false, _) => Pose::Paused,
                (true, Some(_)) => Pose::Wreck(0),
                (true, None) => Pose::Still,
            };
            return (pose, ms(250));
        }
        // A resting keyboard does not type.
        if let Some(rest) = rage.rest {
            *self = Keyboard {
                seen: self.seen,
                ..Default::default()
            };
            let t = REST.saturating_sub(ms(rage.left));
            return if rest.boom && t < BOOM_FOR {
                (Pose::Boom(nth(t, BOOM_STEP, 2) as u8), ms(50))
            } else {
                (Pose::Wreck(nth(t, WRECK_STEP, 4) as u8), ms(70))
            };
        }
        if new > 0 {
            self.last_key = Some(now);
            self.recent.extend((0..new.min(12)).map(|_| now));
            self.queue = (self.queue + new).min(2);
        }
        while self.recent.front().is_some_and(|t| now - *t >= SPEED_WINDOW) {
            self.recent.pop_front();
        }
        let speed = [SLOW, FAST].iter().filter(|at| self.recent.len() >= **at).count() as u8;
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
            let pose = match (down, speed) {
                (true, 0) => Pose::Tap(self.key, 0),
                (true, s) => Pose::Tap(4 + self.key % 2, s / 2),
                (false, s) => Pose::Hop(1 + s),
            };
            return (pose, TAP_STEP);
        }
        let idle = now - self.last_key.unwrap_or_default();
        if rage.heat >= HOT && idle >= PANT_AFTER {
            return (Pose::Pant(nth(idle, PANT_STEP, 4) as u8), ms(60));
        }
        if idle.as_millis() % BLINK_EVERY.as_millis() >= (BLINK_EVERY - BLINK_FOR).as_millis() {
            return (Pose::Blink, ms(100));
        }
        (
            Pose::Breath(BREATH[(nth(idle, BREATH_STEP, 6) + 1) % 6]),
            ms(if idle < ms(1000) { 50 } else { 100 }),
        )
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
        Pose::Hop(_) => png!("breath1"),
        Pose::Tap(0, _) => png!("tap0"),
        Pose::Tap(1, _) => png!("tap1"),
        Pose::Tap(2, _) => png!("tap2"),
        Pose::Tap(3, _) => png!("tap3"),
        Pose::Tap(4, _) => png!("tap4"),
        Pose::Tap(_, _) => png!("tap5"),
        Pose::Pant(0) => png!("pant0"),
        Pose::Pant(1) => png!("pant1"),
        Pose::Pant(2) => png!("pant2"),
        Pose::Pant(_) => png!("pant3"),
        Pose::Wreck(0) => png!("wreck0"),
        Pose::Wreck(1) => png!("wreck1"),
        Pose::Wreck(2) => png!("wreck2"),
        Pose::Wreck(_) => png!("wreck3"),
        Pose::Boom(0) => png!("boom0"),
        Pose::Boom(_) => png!("boom1"),
    }
}

/// How many pixels the frame is raised: one step is one pixel.
pub fn lift_of(pose: Pose) -> usize {
    match pose {
        Pose::Tap(_, n) | Pose::Hop(n) => n.into(),
        _ => 0,
    }
}

/// Moves the picture up by `n` rows; the room at the bottom stays empty. `width` is in pixels.
pub fn lift(rgba: &mut [u8], width: usize, n: usize) {
    let cut = (n * width * 4).min(rgba.len());
    let len = rgba.len();
    rgba.copy_within(cut.., 0);
    rgba[len - cut..].fill(0);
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
    use crate::rage::Rage;

    const COOL: View = View {
        heat: 0,
        rest: None,
        left: 0,
        next: None,
    };

    /// Runs a keyboard from `from` to `to` ms, as the app does, with `typed(ms)` keys so far. Returns (ms, pose).
    fn run(k: &mut Keyboard, from: u64, to: u64, typed: impl Fn(u64) -> u64) -> Vec<(u64, Pose)> {
        let mut out = Vec::new();
        let mut t = from;
        while t < to {
            let (pose, wait) = k.step(ms(t), typed(t), true, false, &COOL);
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
        frames
            .iter()
            .filter(|(_, p)| std::mem::replace(&mut last, *p) != *p && matches!(p, Pose::Tap(..)))
            .count()
    }

    #[test]
    fn paused_closes_eyes_whatever_else() {
        let mut k = Keyboard::default();
        assert_eq!(k.step(ms(0), 0, false, false, &COOL).0, Pose::Paused);
        assert_eq!(k.step(ms(100), 9, false, true, &COOL).0, Pose::Paused);
        // Keys from before the pause do not play after it.
        assert!(matches!(k.step(ms(200), 9, true, false, &COOL).0, Pose::Breath(_)));
    }

    #[test]
    fn reduced_motion_holds_still_while_typing() {
        let mut k = Keyboard::default();
        for i in 0..40 {
            assert_eq!(k.step(ms(i * 50), i, true, true, &COOL).0, Pose::Still);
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
    fn faster_typing_bounces_more() {
        let peak = |per_sec: u64| {
            let mut k = Keyboard::default();
            let frames = run(&mut k, 0, 3000, |t| t * per_sec / 1000);
            frames.iter().map(|(_, p)| lift_of(*p)).max().unwrap()
        };
        assert_eq!(peak(0), 0);
        let (slow, mid, fast) = (peak(2), peak(6), peak(20));
        assert!(0 < slow && slow < mid && mid < fast, "{slow} {mid} {fast}");
        // Two keys at once only when fast.
        let two = |per_sec: u64| {
            let frames = run(&mut Keyboard::default(), 0, 3000, |t| t * per_sec / 1000);
            frames.iter().any(|(_, p)| matches!(p, Pose::Tap(4.., _)))
        };
        assert!(!two(2) && two(6));
    }

    #[test]
    fn settles_within_a_second_of_stopping() {
        let mut k = Keyboard::default();
        run(&mut k, 0, 3000, |t| t / 40);
        let after = run(&mut k, 3000, 4500, |_| 75);
        assert!(after.iter().filter(|(t, _)| *t >= 3500).all(|(_, p)| lift_of(*p) == 0));
    }

    #[test]
    fn lifts_the_picture_by_rows() {
        let mut px = [1u8; 3 * 2 * 4]; // 2 px wide, 3 rows
        px[8..16].fill(2);
        lift(&mut px, 2, 1);
        assert_eq!(px[..8], [2; 8]);
        assert_eq!(px[16..], [0; 8]);
        lift(&mut px, 2, 9); // more than the picture: all gone, no panic
        assert!(px.iter().all(|b| *b == 0));
    }

    #[test]
    fn rests_as_soon_as_typing_stops() {
        let mut k = Keyboard::default();
        run(&mut k, 0, 3000, |t| t / 40);
        let after = run(&mut k, 3000, 5000, |_| 75);
        let last_tap = after
            .iter()
            .filter(|(_, p)| matches!(p, Pose::Tap(..)))
            .map(|(t, _)| *t)
            .max()
            .unwrap_or(0);
        assert!(last_tap < 3300, "still pressing at {last_tap}");
    }

    #[test]
    fn pants_only_when_stopped_hot_and_a_key_ends_it_at_once() {
        let hot = View { heat: 70, ..COOL };
        let mut k = Keyboard::default();
        k.step(ms(0), 0, true, false, &hot);
        assert!(matches!(k.step(ms(50), 1, true, false, &hot).0, Pose::Tap(..)));
        assert!(matches!(k.step(ms(2000), 1, true, false, &hot).0, Pose::Pant(_)));
        assert!(matches!(k.step(ms(2100), 2, true, false, &hot).0, Pose::Tap(..)));
        assert!(!matches!(k.step(ms(5000), 2, true, false, &COOL).0, Pose::Pant(_)));
    }

    #[test]
    fn a_full_gauge_bursts_then_rests_whatever_is_typed() {
        let mut rage = Rage::default();
        rage.step(ms(0), 0, true);
        assert!(rage.step(ms(1), 500, true));
        let mut k = Keyboard::default();
        let mut at = |t: u64| k.step(ms(t), t, true, false, &rage.view(ms(t))).0;
        let boom = rage.view(ms(1)).rest.unwrap().boom;
        assert_eq!(matches!(at(100), Pose::Boom(_)), boom);
        assert!(matches!(at(5000), Pose::Wreck(_)));
        assert!(matches!(at(9_000), Pose::Wreck(_)));
    }

    #[test]
    fn reddens_the_dark_parts_by_level() {
        assert_eq!([0, 29, 30, 60, 85, 100].map(level), [0, 0, 1, 2, 3, 3]);
        let mut px = [0, 0, 0, 128, 255, 246, 230, 255];
        redden(&mut px, 3);
        assert_eq!(px, [240, 30, 30, 128, 255, 246, 230, 255]);
    }

    #[test]
    fn every_pose_has_a_frame() {
        let many = (0..6).flat_map(|i| {
            [
                Pose::Breath(i),
                Pose::Tap(i, 1),
                Pose::Hop(i),
                Pose::Pant(i),
                Pose::Wreck(i),
                Pose::Boom(i),
            ]
        });
        for p in many.chain([Pose::Paused, Pose::Still, Pose::Blink]) {
            assert!(frame(p).starts_with(b"\x89PNG"));
        }
    }
}
