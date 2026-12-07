// Meshes that do not depend on the character: the keyboard and the particles.
import { clamp, cone, mesh, rbox2, smax, smin, type P3, type Shape } from "./sdf";

export const PITCH = 0.37; // distance between two keys
export const KB = { w: PITCH * 5 + 0.2, d: PITCH * 3 + 0.2, top: 0.31 };

function keycap(units: number): Shape {
  const hx = (units * PITCH - 0.035) / 2;
  const hz = (PITCH - 0.035) / 2;
  return mesh(
    (p) => {
      const s = clamp(p[1] / 0.19) * 0.055;
      let d = smax(rbox2(p[0], p[2], hx - s, hz - s, 0.1) * 0.97, p[1] - 0.19, 0.1);
      d = smax(d, -(Math.hypot(Math.max(Math.abs(p[0]) - (hx - hz), 0), p[1] - 0.19 - 0.5 + 0.035, p[2]) - 0.5), 0.04);
      return smax(d, -p[1], 0.04);
    },
    [
      [-hx - 0.04, -0.04, -hz - 0.04],
      [hx + 0.04, 0.28, hz + 0.04],
    ],
    0.022,
  );
}

const keyboardCase = (p: P3) => {
  const outer = smax(rbox2(p[0], p[2], KB.w / 2, KB.d / 2, 0.2), Math.abs(p[1] - 0.11) - 0.11, 0.12);
  const tray = smax(rbox2(p[0], p[2], KB.w / 2 - 0.085, KB.d / 2 - 0.085, 0.13), 0.13 - p[1], 0.03);
  return smax(outer, -tray, 0.04);
};

const letterZ = (p: P3) => {
  const line = (a: P3, b: P3) => cone(p, a, b, 0.035, 0.035);
  const top = line([-0.1, 0.12, 0], [0.1, 0.12, 0]);
  const slash = line([0.1, 0.12, 0], [-0.1, -0.12, 0]);
  return smin(smin(top, slash, 0.02), line([-0.1, -0.12, 0], [0.1, -0.12, 0]), 0.02);
};

export function propShapes(): Record<string, Shape> {
  return {
    case: mesh(
      keyboardCase,
      [
        [-1.2, -0.04, -0.8],
        [1.2, 0.3, 0.8],
      ],
      0.024,
    ),
    key: keycap(1),
    space: keycap(3),
    drop: mesh(
      (p) => cone(p, [0, 0, 0], [0, 0.2, 0], 0.11, 0.015),
      [
        [-0.14, -0.14, -0.14],
        [0.14, 0.26, 0.14],
      ],
      0.028,
    ),
    confetti: mesh(
      (p) => Math.max(rbox2(p[0], p[1], 0.09, 0.09, 0.035), Math.abs(p[2]) - 0.016),
      [
        [-0.12, -0.12, -0.05],
        [0.12, 0.12, 0.05],
      ],
      0.016,
    ),
    z: mesh(
      letterZ,
      [
        [-0.16, -0.18, -0.06],
        [0.16, 0.18, 0.06],
      ],
      0.018,
    ),
  };
}
