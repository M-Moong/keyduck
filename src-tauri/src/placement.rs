//! Where the menu bar panel and the toast go. Pure maths on physical pixels, so mixed scale
//! factors and displays with negative coordinates are testable without a screen.

/// A rectangle in physical pixels. Coordinates may be negative (displays left of or above the main one).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

impl Area {
    fn right(&self) -> i32 {
        self.x + self.w
    }
    fn bottom(&self) -> i32 {
        self.y + self.h
    }
    fn contains(&self, p: (i32, i32)) -> bool {
        p.0 >= self.x && p.0 < self.right() && p.1 >= self.y && p.1 < self.bottom()
    }
}

/// One display in desktop units: logical points on macOS, physical pixels on Windows.
#[derive(Clone, Copy, Debug)]
pub struct Display {
    pub bounds: Area,
    pub work: Area,
    /// Desktop units per logical point of window size.
    pub per_pt: f64,
    /// The tray icon rectangle arrives multiplied by this (macOS: the display's scale factor).
    pub tray_scale: f64,
}

/// The display under the pointer. Falls back to the first one (the primary).
pub fn display_at(displays: &[Display], p: (i32, i32)) -> Option<Display> {
    displays
        .iter()
        .find(|d| d.bounds.contains(p))
        .or(displays.first())
        .copied()
}

/// Panel position on the display that was clicked. The pointer picks the display, because the
/// scaled tray rectangle alone can match two displays with different scale factors.
pub fn tray_panel_origin(
    displays: &[Display],
    cursor: (i32, i32),
    tray: Area,
    size_pt: (f64, f64),
) -> Option<(i32, i32)> {
    let d = display_at(displays, cursor)?;
    let unit = |v: i32| (v as f64 / d.tray_scale).round() as i32;
    let mut icon = Area {
        x: unit(tray.x),
        y: unit(tray.y),
        w: unit(tray.w),
        h: unit(tray.h),
    };
    // If macOS reports the icon of another display's menu bar, open under the pointer instead.
    if !d.bounds.contains((icon.x + icon.w / 2, icon.y + icon.h / 2)) {
        icon = Area {
            x: cursor.0,
            y: cursor.1,
            w: 0,
            h: 0,
        };
    }
    Some(panel_origin(icon, size_pt, d.per_pt, d.work))
}

/// Gaps and margins in logical points.
const GAP_PT: f64 = 6.0;
const MARGIN_PT: f64 = 12.0;

/// Top-left corner for a panel of `size_pt` (logical points) centred under or above the tray icon.
/// Below the icon when the icon is in the top half of the work area (macOS menu bar), above it otherwise (Windows taskbar at the bottom).
pub fn panel_origin(icon: Area, size_pt: (f64, f64), scale: f64, work: Area) -> (i32, i32) {
    let (w, h) = to_px(size_pt, scale);
    let gap = (GAP_PT * scale).round() as i32;
    let centre_x = icon.x + icon.w / 2;
    let x = clamp(centre_x - w / 2, work.x, work.right() - w);
    let icon_mid = icon.y + icon.h / 2;
    let work_mid = work.y + work.h / 2;
    let y = if icon_mid < work_mid {
        icon.bottom() + gap
    } else {
        icon.y - h - gap
    };
    (x, clamp(y, work.y, work.bottom() - h))
}

/// For a window of `inner` size with a `frame` around it (title bar and borders), all in physical pixels:
/// its new inner size as `w` and `h`, and its new top-left corner. None when it fits the work area as it is.
pub fn fit_window(work: Area, inner: (i32, i32), frame: (i32, i32)) -> Option<Area> {
    let w = inner.0.min(work.w - frame.0);
    let h = inner.1.min(work.h - frame.1);
    ((w, h) != inner).then(|| Area {
        x: work.x + (work.w - w - frame.0) / 2,
        y: work.y,
        w,
        h,
    })
}

/// A window `win` that needs `need` more width on its right, inside `work`: how far it moves left and how much
/// wider it gets. It moves only as far as the room on the right falls short, and never out of the work area on the
/// left; when that is not enough, `added` is less than `need`, and what is added covers part of the window.
pub fn widen_window(work: Area, win: Area, need: i32) -> (i32, i32) {
    let free = work.right() - win.right();
    let shift = (need - free).clamp(0, (win.x - work.x).max(0));
    (shift, need.min(free + shift).max(0))
}

/// The window's width once the panel's `added` pixels are taken off again, but not below `min`, nor wider than now.
pub fn without_panel(width: f64, added: f64, min: f64) -> f64 {
    (width - added).max(min.min(width))
}

/// Top-right corner of the work area, below the menu bar. Used by the toast.
pub fn top_right_origin(size_pt: (f64, f64), scale: f64, work: Area) -> (i32, i32) {
    let (w, _h) = to_px(size_pt, scale);
    let margin = (MARGIN_PT * scale).round() as i32;
    (work.right() - w - margin, work.y + margin)
}

fn to_px(size_pt: (f64, f64), scale: f64) -> (i32, i32) {
    ((size_pt.0 * scale).round() as i32, (size_pt.1 * scale).round() as i32)
}

fn clamp(v: i32, lo: i32, hi: i32) -> i32 {
    if hi < lo {
        lo
    } else {
        v.clamp(lo, hi)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PANEL: (f64, f64) = crate::panel::SIZE_PT;

    /// Built-in 1512x982 pt display at 2x, menu bar 37 pt tall: the work area starts below it.
    fn builtin_work() -> Area {
        Area {
            x: 0,
            y: 74,
            w: 3024,
            h: 1890,
        }
    }

    fn icon_on_builtin(x: i32) -> Area {
        Area { x, y: 0, w: 44, h: 74 }
    }

    #[test]
    fn a_window_is_made_smaller_only_when_it_does_not_fit() {
        let work = |w, h| Area { x: 0, y: 0, w, h };
        assert_eq!(fit_window(work(1920, 1032), (880, 740), (16, 39)), None);
        assert_eq!(
            fit_window(work(1366, 720), (880, 740), (16, 39)),
            Some(Area {
                x: 235,
                y: 0,
                w: 880,
                h: 681
            })
        );
        assert_eq!(
            fit_window(work(800, 560), (880, 740), (16, 39)),
            Some(Area {
                x: 0,
                y: 0,
                w: 784,
                h: 521
            })
        );
    }

    #[test]
    fn a_window_widens_to_the_right_and_moves_left_only_as_far_as_it_must() {
        // Second display to the left: work area from -1920 to 0.
        let work = Area {
            x: -1920,
            y: 0,
            w: 1920,
            h: 1032,
        };
        let win = |x, w| Area { x, y: 40, w, h: 740 };
        // Room on the right: no move.
        assert_eq!(widen_window(work, win(-1500, 880), 360), (0, 360));
        // 220 short: moves exactly 220.
        assert_eq!(widen_window(work, win(-1020, 880), 360), (220, 360));
        // Close to the left edge: moves as far as it can and the panel covers the rest.
        assert_eq!(widen_window(work, win(-1900, 1800), 360), (20, 120));
        // Already as wide as the screen: nothing to add.
        assert_eq!(widen_window(work, win(-1920, 1920), 360), (0, 0));
    }

    #[test]
    fn closing_the_panel_never_leaves_less_than_the_smallest_window() {
        assert_eq!(without_panel(1240.0, 360.0, 800.0), 880.0);
        assert_eq!(without_panel(900.0, 360.0, 800.0), 800.0);
        assert_eq!(without_panel(700.0, 360.0, 800.0), 700.0);
    }

    #[test]
    fn panel_hangs_below_the_menu_bar_icon_and_is_centred_on_it() {
        let icon = icon_on_builtin(2000);
        let (x, y) = panel_origin(icon, PANEL, 2.0, builtin_work());
        assert_eq!(x, 2022 - 340); // icon centre 2022, panel 680 px wide
        assert_eq!(y, 74 + 12);
    }

    #[test]
    fn panel_is_clamped_at_the_left_and_right_screen_edges() {
        let left = panel_origin(icon_on_builtin(0), PANEL, 2.0, builtin_work());
        assert_eq!(left.0, 0);
        let right = panel_origin(icon_on_builtin(3000), PANEL, 2.0, builtin_work());
        assert_eq!(right.0, 3024 - 680);
    }

    #[test]
    fn panel_on_a_display_with_negative_coordinates_stays_on_that_display() {
        // External display left of the built-in one: x from -3008*2 ... ; work area measured in physical px.
        let work = Area {
            x: -6016,
            y: -300 + 40,
            w: 6016,
            h: 3340,
        };
        let icon = Area {
            x: -4100,
            y: -300,
            w: 44,
            h: 40,
        };
        let (x, y) = panel_origin(icon, PANEL, 2.0, work);
        assert!(x >= work.x && x + 680 <= work.right(), "x {x} outside {work:?}");
        assert!(y >= work.y && y + 192 <= work.bottom());
    }

    #[test]
    fn mixed_scale_factors_use_the_clicked_displays_scale() {
        // 1x external display: the same 340x96 pt panel is 340x96 px, not 680x192.
        let work = Area {
            x: 3024,
            y: 25,
            w: 3008,
            h: 1667,
        };
        let icon = Area {
            x: 5000,
            y: 0,
            w: 22,
            h: 25,
        };
        let (x, _) = panel_origin(icon, PANEL, 1.0, work);
        assert_eq!(x, 5011 - 170);
        let (x2, _) = panel_origin(icon, PANEL, 2.0, work);
        assert_eq!(x2, 5011 - 340);
    }

    #[test]
    fn taskbar_at_the_bottom_puts_the_panel_above_the_icon() {
        let work = Area {
            x: 0,
            y: 0,
            w: 1920,
            h: 1040,
        }; // 1080 display, 40 px taskbar
        let icon = Area {
            x: 1800,
            y: 1050,
            w: 24,
            h: 24,
        };
        // The icon sits in the taskbar, below the work area: the panel's bottom edge stops at the work area's bottom.
        let (_, y) = panel_origin(icon, PANEL, 1.0, work);
        assert_eq!(y, 1040 - 96);
    }

    /// A macOS display in points, 37 pt menu bar.
    fn mac(x: i32, y: i32, w: i32, h: i32, scale: f64) -> Display {
        Display {
            bounds: Area { x, y, w, h },
            work: Area {
                x,
                y: y + 37,
                w,
                h: h - 37,
            },
            per_pt: 1.0,
            tray_scale: scale,
        }
    }

    /// What tray-icon sends for a 22x24 pt icon at point (x, y) on a display of this scale.
    fn tray(x: i32, y: i32, scale: f64) -> Area {
        let px = |v: i32| (v as f64 * scale) as i32;
        Area {
            x: px(x),
            y: px(y),
            w: px(22),
            h: px(24),
        }
    }

    #[test]
    fn two_displays_open_the_panel_under_the_clicked_icon() {
        for (s1, s2) in [(2.0, 2.0), (2.0, 1.0), (1.0, 2.0)] {
            let first = mac(0, 0, 1512, 982, s1);
            // Right of, left of and above the first display.
            for (x, y) in [(1512, 0), (-3008, -400), (-500, -1692)] {
                let second = mac(x, y, 3008, 1692, s2);
                let displays = [first, second];
                for (d, ix) in [(first, 1200), (second, x + 2000), (first, 1200)] {
                    let top = d.bounds.y;
                    let got = tray_panel_origin(&displays, (ix + 11, top + 12), tray(ix, top, d.tray_scale), PANEL);
                    assert_eq!(
                        got,
                        Some((ix + 11 - 170, top + 37)),
                        "scales {s1}/{s2}, second at {x},{y}, icon {ix}"
                    );
                }
            }
        }
    }

    #[test]
    fn icon_reported_on_the_other_display_falls_back_to_the_pointer() {
        let displays = [mac(0, 0, 1512, 982, 2.0), mac(1512, 0, 3008, 1692, 2.0)];
        let got = tray_panel_origin(&displays, (4000, 10), tray(1200, 0, 2.0), PANEL);
        assert_eq!(got, Some((4000 - 170, 37)));
    }

    #[test]
    fn display_under_the_pointer_is_found_for_the_toast() {
        let displays = [mac(0, 0, 1512, 982, 2.0), mac(1512, 0, 3008, 1692, 2.0)];
        assert_eq!(display_at(&displays, (1200, 500)).unwrap().bounds.x, 0);
        assert_eq!(display_at(&displays, (1600, 500)).unwrap().bounds.x, 1512);
    }

    #[test]
    fn toast_sits_top_right_under_the_menu_bar_with_margin() {
        let work = builtin_work();
        let (x, y) = top_right_origin((340.0, 96.0), 2.0, work);
        assert_eq!(x, 3024 - 680 - 24);
        assert_eq!(y, 74 + 24);
    }
}
