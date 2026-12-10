// Run with `pnpm test`.
import assert from "node:assert/strict";
import { test } from "vitest";
import { Change } from "../src/character/change.ts";
import { Bag, level, Mood } from "../src/character/mood.ts";

const DT = 1 / 60;

test("the gauge shows in three steps", () => {
  assert.deepEqual([0, 29, 30, 59, 60, 84, 85, 100].map(level), [0, 0, 1, 1, 2, 2, 3, 3]);
});

test("a stop only rests or pants, by how hot it is, and a key goes straight back to the same work", () => {
  for (const [heat, after] of [
    [0, "idle"],
    [59, "idle"],
    [60, "pant"],
    [99, "pant"],
  ]) {
    const m = new Mood();
    for (let i = 0; i < 40; i++) m.press(i * 0.1);
    assert.equal(m.step(3.95, heat), null, "no rest while typing");
    assert.equal(m.step(6, heat), after);
    assert.equal(m.press(6), "fast");
    assert.equal(m.step(6 + DT, heat), null);
  }
});

test("a bag shows everything and never repeats", () => {
  const bag = new Bag(["a", "b", "c"]);
  let last;
  for (let i = 0; i < 300; i++) {
    const round = [bag.next(), bag.next(), bag.next()];
    assert.equal(new Set(round).size, 3);
    assert.notEqual(round[0], last);
    last = round[2];
  }
});

// Steps a change and checks that the stage never jumps. Returns whoever was put on it, and the time taken.
function finish(c, seconds = 5) {
  const shown = [];
  let t = 0;
  while (c.phase !== "done" && t < seconds) {
    const size = c.size;
    const next = c.step(DT);
    if (next) shown.push(next);
    assert.ok(Math.abs(c.size - size) < 0.25, `jump from ${size} to ${c.size}`);
    t += DT;
  }
  return { shown, t };
}

test("a change takes 0.6 to 0.9 s", () => {
  const c = new Change();
  c.leave();
  c.arrive("dog");
  const { shown, t } = finish(c);
  assert.deepEqual(shown, ["dog"]);
  assert.ok(t > 0.6 && t < 0.9, `${t}`);
  assert.equal(c.size, 1);
});

test("the keycap spins until the new character is ready", () => {
  const c = new Change();
  c.leave();
  assert.deepEqual(finish(c, 3).shown, []);
  assert.equal(c.phase, "cap");
  c.arrive("cat");
  assert.deepEqual(finish(c).shown, ["cat"]);
});

test("fast repeated choices end on the last one", () => {
  for (let gap = 1; gap < 60; gap++) {
    const c = new Change();
    const shown = [];
    for (const id of ["dog", "cat", "duck", "dog", "cat"]) {
      c.leave();
      c.arrive(id);
      for (let i = 0; i < gap; i++) {
        const size = c.size;
        const next = c.step(DT);
        if (next) shown.push(next);
        assert.ok(Math.abs(c.size - size) < 0.25);
      }
    }
    shown.push(...finish(c).shown);
    assert.equal(shown.at(-1), "cat", `one choice every ${gap} frames`);
    assert.equal(c.size, 1);
  }
});

test("a character that was ready too late for an older choice does not appear", () => {
  const c = new Change();
  c.leave();
  c.arrive("dog");
  c.step(DT);
  c.leave(); // cat, still being built
  assert.deepEqual(finish(c, 2).shown, []);
});
