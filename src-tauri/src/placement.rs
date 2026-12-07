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

    const PANEL: (f64, f64) = (320.0, 420.0);

    /// Built-in 1512x982 pt display at 2x, menu bar 37 pt tall: the work area starts below it.
    fn builtin_work() -> Area {
        Area { x: 0, y: 74, w: 3024, h: 1890 }
    }

    fn icon_on_builtin(x: i32) -> Area {
        Area { x, y: 0, w: 44, h: 74 }
    }

    #[test]
    fn panel_hangs_below_the_menu_bar_icon_and_is_centred_on_it() {
        let icon = icon_on_builtin(2000);
        let (x, y) = panel_origin(icon, PANEL, 2.0, builtin_work());
        assert_eq!(x, 2022 - 320); // icon centre 2022, panel 640 px wide
        assert_eq!(y, 74 + 12);
    }

    #[test]
    fn panel_is_clamped_at_the_left_and_right_screen_edges() {
        let left = panel_origin(icon_on_builtin(0), PANEL, 2.0, builtin_work());
        assert_eq!(left.0, 0);
        let right = panel_origin(icon_on_builtin(3000), PANEL, 2.0, builtin_work());
        assert_eq!(right.0, 3024 - 640);
    }

    #[test]
    fn panel_on_a_display_with_negative_coordinates_stays_on_that_display() {
        // External display left of the built-in one: x from -3008*2 ... ; work area measured in physical px.
        let work = Area { x: -6016, y: -300 + 40, w: 6016, h: 3340 };
        let icon = Area { x: -4100, y: -300, w: 44, h: 40 };
        let (x, y) = panel_origin(icon, PANEL, 2.0, work);
        assert!(x >= work.x && x + 640 <= work.right(), "x {x} outside {work:?}");
        assert!(y >= work.y && y + 840 <= work.bottom());
    }

    #[test]
    fn mixed_scale_factors_use_the_clicked_displays_scale() {
        // 1x external display: the same 320x420 pt panel is 320x420 px, not 640x840.
        let work = Area { x: 3024, y: 25, w: 3008, h: 1667 };
        let icon = Area { x: 5000, y: 0, w: 22, h: 25 };
        let (x, _) = panel_origin(icon, PANEL, 1.0, work);
        assert_eq!(x, 5011 - 160);
        let (x2, _) = panel_origin(icon, PANEL, 2.0, work);
        assert_eq!(x2, 5011 - 320);
    }

    #[test]
    fn taskbar_at_the_bottom_puts_the_panel_above_the_icon() {
        let work = Area { x: 0, y: 0, w: 1920, h: 1040 }; // 1080 display, 40 px taskbar
        let icon = Area { x: 1800, y: 1050, w: 24, h: 24 };
        // The icon sits in the taskbar, below the work area: the panel's bottom edge stops at the work area's bottom.
        let (_, y) = panel_origin(icon, PANEL, 1.0, work);
        assert_eq!(y, 1040 - 420);
    }

    #[test]
    fn toast_sits_top_right_under_the_menu_bar_with_margin() {
        let work = builtin_work();
        let (x, y) = top_right_origin((340.0, 96.0), 2.0, work);
        assert_eq!(x, 3024 - 680 - 24);
        assert_eq!(y, 74 + 24);
    }
}
