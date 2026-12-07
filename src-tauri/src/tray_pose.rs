//! Menu bar character pose: pure state logic plus the frame bytes for each pose.

use std::time::Duration;

/// A key pressed within this window counts as typing.
pub const TYPING_WINDOW: Duration = Duration::from_secs(1);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pose {
    /// Counting is paused: eyes closed.
    Paused,
    /// Reduce Motion is on: open eyes, no movement.
    Still,
    /// Idle: the body bobs between two frames every 2 s.
    Bob(u8),
    /// Typing: the paw taps between two frames, one change per 250 ms tick.
    Tap(u8),
}

/// `tick` counts 250 ms ticks. Each pose changes at most 4 times per second.
pub fn pose(running: bool, reduce_motion: bool, since_key: Option<Duration>, tick: u32) -> Pose {
    if !running {
        return Pose::Paused;
    }
    if reduce_motion {
        return Pose::Still;
    }
    match since_key {
        Some(age) if age < TYPING_WINDOW => Pose::Tap((tick % 2) as u8),
        _ => Pose::Bob(((tick / 8) % 2) as u8),
    }
}

#[cfg(target_os = "macos")]
pub fn frame(pose: Pose) -> &'static [u8] {
    match pose {
        Pose::Paused => include_bytes!("../icons/tray/mac/paused.png"),
        Pose::Still => include_bytes!("../icons/tray/mac/still.png"),
        Pose::Bob(0) => include_bytes!("../icons/tray/mac/bob0.png"),
        Pose::Bob(_) => include_bytes!("../icons/tray/mac/bob1.png"),
        Pose::Tap(0) => include_bytes!("../icons/tray/mac/tap0.png"),
        Pose::Tap(_) => include_bytes!("../icons/tray/mac/tap1.png"),
    }
}

#[cfg(not(target_os = "macos"))]
pub fn frame(pose: Pose) -> &'static [u8] {
    match pose {
        Pose::Paused => include_bytes!("../icons/tray/win/paused.png"),
        Pose::Still => include_bytes!("../icons/tray/win/still.png"),
        Pose::Bob(0) => include_bytes!("../icons/tray/win/bob0.png"),
        Pose::Bob(_) => include_bytes!("../icons/tray/win/bob1.png"),
        Pose::Tap(0) => include_bytes!("../icons/tray/win/tap0.png"),
        Pose::Tap(_) => include_bytes!("../icons/tray/win/tap1.png"),
    }
}

/// macOS Reduce Motion (System Settings > Accessibility > Display). Read by the ticker every 2 s.
#[cfg(target_os = "macos")]
pub fn reduce_motion() -> bool {
    use objc2_app_kit::NSWorkspace;
    NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
}

/// Windows has no per-process Reduce Motion flag; the character always animates there.
#[cfg(not(target_os = "macos"))]
pub fn reduce_motion() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ms(n: u64) -> Duration {
        Duration::from_millis(n)
    }

    #[test]
    fn paused_closes_eyes_whatever_else() {
        assert_eq!(pose(false, false, Some(ms(0)), 1), Pose::Paused);
        assert_eq!(pose(false, true, None, 9), Pose::Paused);
    }

    #[test]
    fn reduced_motion_holds_still_while_typing() {
        for tick in 0..16 {
            assert_eq!(pose(true, true, Some(ms(0)), tick), Pose::Still);
            assert_eq!(pose(true, true, None, tick), Pose::Still);
        }
    }

    #[test]
    fn typing_taps_between_two_frames() {
        assert_eq!(pose(true, false, Some(ms(100)), 4), Pose::Tap(0));
        assert_eq!(pose(true, false, Some(ms(100)), 5), Pose::Tap(1));
        assert_eq!(pose(true, false, Some(ms(900)), 6), Pose::Tap(0));
    }

    #[test]
    fn settles_to_idle_within_one_second_of_last_key() {
        assert!(matches!(pose(true, false, Some(ms(999)), 3), Pose::Tap(_)));
        assert!(matches!(pose(true, false, Some(TYPING_WINDOW), 3), Pose::Bob(_)));
        assert!(matches!(pose(true, false, None, 3), Pose::Bob(_)));
    }

    #[test]
    fn idle_bobs_slowly() {
        let frames: Vec<Pose> = (0..32).map(|t| pose(true, false, None, t)).collect();
        let changes = frames.windows(2).filter(|w| w[0] != w[1]).count();
        // 32 ticks = 8 s: one change every 2 s.
        assert_eq!(changes, 3);
        assert_eq!(frames[0], Pose::Bob(0));
        assert_eq!(frames[8], Pose::Bob(1));
    }

    #[test]
    fn typing_changes_at_most_four_times_per_second() {
        let frames: Vec<Pose> = (0..4).map(|t| pose(true, false, Some(ms(0)), t)).collect();
        let changes = frames.windows(2).filter(|w| w[0] != w[1]).count();
        assert!(changes <= 4, "{changes} changes in one second");
    }

    #[test]
    fn every_pose_has_a_frame() {
        for p in [Pose::Paused, Pose::Still, Pose::Bob(0), Pose::Bob(1), Pose::Tap(0), Pose::Tap(1)] {
            assert!(frame(p).starts_with(b"\x89PNG"));
        }
    }
}
