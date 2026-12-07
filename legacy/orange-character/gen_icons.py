"""Writes the icon SVG sources of the former orange character. Kept for reference; the app no longer uses them.

Run: python3 gen_icons.py
Outputs: icons/app-icon.svg, icons/tray/mac/*.svg (monochrome template), icons/tray/win/*.svg (colour).
Rasterize with `pnpm tauri icon <svg> -p 44` (mac) and `-p 32` (win); the PNGs sit next to the SVGs.
"""
import os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icons")

FUR, LEAF, FACE, EYE, KB, KEY, PAW, CHEEK = (
    "#ff7a4d", "#2c8a5f", "#ffd9b8", "#17392b", "#0a1a14", "#e9fff4", "#f0622f", "#ffac8c")
BG_TOP, BG_BOT = "#24664d", "#17392b"

BODY_FUR = "M70 200C58 110 92 44 150 44s92 66 80 156z"
BODY_LEAF = "M150 46c-3-19 7-31 25-32-1 18-9 29-25 32z"


def character(tx, ty, s, dy, eye_rx, eye_ry, closed, mono, mouth_w, cheeks, mouth=True, eye_y=98):
    """Body with face. (tx,ty,s) map the 300x225 pet box; eyes are placed in output units.

    In mono (template) output the eyes and mouth are holes: they are cut from the mask, so they
    show the menu bar behind them instead of sitting on the black fur.
    """
    def T(x, y):
        return (x * s + tx, y * s + ty + dy)

    face = T(150, 156)
    features = []
    ink = "#000" if mono else EYE
    for ex in (125, 175):
        cx, cy = T(ex, eye_y)
        if closed:
            w = eye_rx * 1.4
            features.append(f'<path d="M{cx-w:.2f} {cy:.2f} q{w:.2f} {eye_ry*1.2:.2f} {2*w:.2f} 0" fill="none" '
                            f'stroke="{ink}" stroke-width="{max(eye_rx*0.6, 0.9):.2f}" stroke-linecap="round"/>')
        else:
            features.append(f'<ellipse cx="{cx:.2f}" cy="{cy:.2f}" rx="{eye_rx:.2f}" ry="{eye_ry:.2f}" fill="{ink}"/>')
    if mouth:
        mx, my = T(140, 112)
        features.append(f'<path d="M{mx:.2f} {my:.2f} q{10*s:.2f} {10*s:.2f} {20*s:.2f} 0" fill="none" stroke="{ink}" '
                        f'stroke-width="{mouth_w:.2f}" stroke-linecap="round"/>')

    g = []
    if mono:
        g.append('<mask id="face-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">'
                 '<rect width="64" height="64" fill="#fff"/>'
                 f'<ellipse cx="{face[0]:.2f}" cy="{face[1]:.2f}" rx="{46*s:.2f}" ry="{42*s:.2f}" fill="#000"/>'
                 + "".join(features) + '</mask>')
        g.append(f'<g mask="url(#face-cut)"><g transform="translate({tx:.2f} {ty+dy:.2f}) scale({s})">'
                 f'<path d="{BODY_FUR}" fill="#000"/><path d="{BODY_LEAF}" fill="#000"/></g></g>')
    else:
        g.append(f'<g transform="translate({tx:.2f} {ty+dy:.2f}) scale({s})">'
                 f'<path d="{BODY_FUR}" fill="{FUR}"/><path d="{BODY_LEAF}" fill="{LEAF}"/>'
                 f'<ellipse cx="150" cy="156" rx="46" ry="42" fill="{FACE}"/></g>')
        g.extend(features)
        if cheeks:
            for ex in (108, 192):
                cx, cy = T(ex, 114)
                g.append(f'<circle cx="{cx:.2f}" cy="{cy:.2f}" r="{8*s:.2f}" fill="{CHEEK}"/>')
    return "\n".join(g)


def svg(size, body, bg=None):
    bgel = bg or ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}">\n'
            f'{bgel}\n{body}\n</svg>\n')


def app_icon():
    """Mint squircle, a character pressing one big keycap. 1024 canvas, 100 px margin (macOS grid)."""
    bg = ('<defs>'
          '<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">'
          '<stop offset="0" stop-color="#d4f3e2"/><stop offset="1" stop-color="#a8dfc1"/></linearGradient>'
          '<linearGradient id="top" x1="0" y1="0" x2="0" y2="1">'
          '<stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e3f8ec"/></linearGradient>'
          '</defs>'
          '<rect x="100" y="100" width="824" height="824" rx="185" fill="url(#bg)"/>')
    s = 2.3
    tx = 512 - 144 * s          # body centred on x=512
    ty = 96                     # face centre ~ y 455 (upper half), leaf top ~ y 128 (inside the squircle)
    parts = [
        character(tx, ty, s, 0, 17, 23, False, False, 12, True, eye_y=106),
        # body continues under the key, so its flat base never shows
        f'<rect x="{tx+70*s:.1f}" y="{ty+180*s:.1f}" width="{160*s:.1f}" height="{70*s:.1f}" fill="{FUR}"/>',
        # dark base the key sinks into
        '<rect x="168" y="700" width="688" height="186" rx="78" fill="#1d4a3a"/>',
        # key front side (darker), then the light top face on it
        '<rect x="200" y="636" width="624" height="200" rx="60" fill="#4f9f80"/>',
        '<rect x="200" y="588" width="624" height="164" rx="60" fill="url(#top)"/>',
        # both paws on the key, overlapping the body above and the key top
        f'<ellipse cx="392" cy="584" rx="68" ry="50" fill="{PAW}"/>',
        f'<ellipse cx="632" cy="584" rx="68" ry="50" fill="{PAW}"/>',
    ]
    return svg(1024, "\n".join(parts), bg)


POSES = {
    # name: (eyes closed, paws: left (x,y,ry), right (x,y,ry), body dy)
    "paused": (True, (20, 51, 2.6), (44, 51, 2.6), 0),
    "still": (False, (20, 51, 2.6), (44, 51, 2.6), 0),
    "bob0": (False, (20, 51, 2.6), (44, 51, 2.6), 0),
    "bob1": (False, (20, 51, 2.6), (44, 51, 2.6), -1.2),
    "tap0": (False, (20, 53, 2.8), (44, 46.5, 2.6), 0),
    "tap1": (False, (20, 46.5, 2.6), (44, 53, 2.8), 0),
}


def tray(name, mono):
    closed, lp, rp, dy = POSES[name]
    # 64 unit box. The body (leaf tip to base) stands on the keyboard bar at y=52.
    s = 0.2715
    tx = 32 - 144 * s
    ty = 52 - 200 * s
    ink_kb = "#000" if mono else KB
    paw = "#000" if mono else PAW
    kb = (f'<rect x="10" y="52" width="44" height="7" rx="2.5" fill="{ink_kb}"/>')
    body = character(tx, ty, s, dy, 3.0, 3.8, closed, mono, 1.6, False, mouth=False)
    paws = "".join(
        f'<ellipse cx="{x}" cy="{y}" rx="4.6" ry="{ry}" fill="{paw}"/>' for x, y, ry in (lp, rp))
    return svg(64, body + "\n" + kb + "\n" + paws)


def main():
    os.makedirs(os.path.join(ROOT, "tray", "mac"), exist_ok=True)
    os.makedirs(os.path.join(ROOT, "tray", "win"), exist_ok=True)
    with open(os.path.join(ROOT, "app-icon.svg"), "w") as f:
        f.write(app_icon())
    for name in POSES:
        with open(os.path.join(ROOT, "tray", "mac", f"{name}.svg"), "w") as f:
            f.write(tray(name, True))
        with open(os.path.join(ROOT, "tray", "win", f"{name}.svg"), "w") as f:
            f.write(tray(name, False))


if __name__ == "__main__":
    main()
