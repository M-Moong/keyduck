import assert from "node:assert/strict";
import { test } from "vitest";
import { Vector3 } from "three";
import { BRUISE, lay } from "../src/character/bruise.ts";
import { charShapes, CHARS, plainSdf } from "../src/character/chars.ts";
import { Character } from "../src/character/rig.ts";
import { grad, march } from "../src/character/sdf.ts";

// The widest a bruise reaches from its middle (stage units): the biggest stain at its biggest size, and a bend of the body.
const REACH = 0.8;
const IDS = ["duck", "dog", "cat", "goat"];

/** The vertices of a bruise at p (of the body `f`) at every size it grows to, or the first thing wrong with them. */
function wrong(f, p, n, near, reach = REACH) {
  const pos = new Float32Array(BRUISE.count * 3),
    nor = new Float32Array(BRUISE.count * 3);
  for (const scale of [1, 1.2, 1.54]) {
    lay(f, p, n, scale, pos, nor);
    for (let i = 0; i < BRUISE.count; i++) {
      const v = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
      if (!v.every(Number.isFinite)) return `vertex ${i} is not finite at ${p} (scale ${scale})`;
      const far = Math.hypot(v[0] - near[0], v[1] - near[1], v[2] - near[2]);
      if (far > reach) return `vertex ${i} is ${far.toFixed(2)} from the bruise at ${p} facing ${n} (scale ${scale})`;
    }
    for (const a of nor) if (!Number.isFinite(a)) return "a normal is not finite";
  }
  return null;
}

test("a blow anywhere near the body lands on its skin, never off in space", () => {
  globalThis.document = {
    createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) }),
  };
  for (const id of IDS) {
    const ch = new Character(id, charShapes(id));
    const f = plainSdf(CHARS[id]);
    for (let x = -2; x <= 2.001; x += 0.4)
      for (let y = -0.5; y <= 2.8; y += 0.35)
        for (const z of [-0.5, 0.3, 1]) {
          const { p, n } = ch.contact(new Vector3(x, y, z));
          assert.ok(Math.abs(f(p.toArray())) < 0.02, `${id}: a blow at ${[x, y, z]} landed ${p.toArray()}`);
          assert.ok(n.toArray().every(Number.isFinite));
        }
  }
}, 60000);

test("every vertex of a bruise is finite and stays by the bruise, wherever it lies and however it is saved", () => {
  for (const id of IDS) {
    const f = plainSdf(CHARS[id]);
    // On the skin, from every side: over the flat front, round the edges, up on the head, at the sides.
    for (const dir of [
      [0, 0, 1],
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0.7, 0.7, 0],
      [-0.7, 0.3, 0.7],
    ]) {
      for (let a = -1.2; a <= 1.2; a += 0.2)
        for (let b = -0.2; b <= 1.7; b += 0.3) {
          const at = [dir[0] ? 0 : a, dir[1] ? 0 : b, dir[2] ? 0.1 : dir[0] ? b : 0.1];
          const from = at.map((c, k) => c + dir[k] * 3);
          const p = march(
            f,
            from,
            dir.map((c) => -c / Math.hypot(...dir)),
          );
          if (Math.abs(f(p)) > 0.01) continue;
          assert.equal(wrong(f, p, grad(f, p).slice(0, 3), p), null, id);
        }
    }
    // Saved off the body by a blow that missed it: the way the bad bruises are stored.
    for (const p of [
      [-4e12, 9e11, -2e12],
      [5.8e12, 3e12, 2e12],
      [1.4e14, 0, 0],
      [0, -3e9, 1],
      [2, 1, 3],
    ]) {
      const n = [0.88, 0, 0.47];
      // Nobody knows where such a spot belongs, but it is on the body (about 1.2 wide) and not light-years off.
      assert.equal(wrong(f, p, n, [0, 0.75, 0], 2.5), null, `${id} ${p}`);
    }
  }
}, 60000);
