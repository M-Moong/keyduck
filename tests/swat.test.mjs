import assert from "node:assert/strict";
import { test } from "vitest";
import { REST } from "../src/character/rig.ts";
import { sulk, swat, SWAT_S, SWATS } from "../src/character/swat.ts";

// Paws stay close: no wider than at rest, no higher than the face, a little way in front; the body does not lunge.
const close = (p, what) => {
  for (const S of ["L", "R"]) {
    const [x, y, z] = [p[`h${S}x`], p[`h${S}y`], p[`h${S}z`]];
    assert.ok(Math.abs(x) <= 1.22 && y >= 0.3 && y <= 1.05 && z <= 1.5, `${what}: paw ${S} at ${x}, ${y}, ${z}`);
  }
  assert.deepEqual([p.x, p.y, p.z, p.bz, p.size], [0, 0, 0, 0, REST.size], `${what}: the body moved`);
};

test("blocking, striking back and sulking keep the paws within reach", () => {
  assert.equal(SWATS.length, 3);
  for (const kind of [...SWATS, "block"]) {
    assert.ok(SWAT_S[kind] >= 0.6 && SWAT_S[kind] <= 0.9);
    for (const side of [-1, 1])
      for (let t = 0; t <= 1.4; t += 1 / 120) {
        const p = { ...REST };
        swat(p, kind, t, side, false);
        close(p, `${kind} ${t.toFixed(2)}`);
      }
  }
  for (let t = 0; t < 7; t += 1 / 60) {
    const p = { ...REST };
    sulk(p, t, false);
    close(p, `sulk ${t.toFixed(2)}`);
  }
});

test("with less motion only the face and the head move", () => {
  const still = Object.keys(REST).filter((k) => /^(h[LR]|hb|f|sq$|puff|b[xz]$|[xyz]$)/.test(k));
  for (const kind of [...SWATS, "block"])
    for (let t = 0; t <= 1; t += 0.05) {
      const p = { ...REST };
      swat(p, kind, t, 1, true);
      for (const k of still) assert.equal(p[k], REST[k], `${kind} ${k}`);
    }
});
