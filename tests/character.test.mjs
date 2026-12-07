// Run with `pnpm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Change } from "../src/character/change.ts";
import { Bag, COLLAPSE_AT, Mood, PANT_AT } from "../src/character/mood.ts";

const DT = 1 / 60;
// Types `rate` keys a second for `seconds`; returns the last thing the mood asked for.
function run(m, at, seconds, rate) {
  let said = null;
  let due = at.now;
  const end = at.now + seconds;
  while (at.now < end) {
    if (rate && at.now >= due) {
      m.press(at.now);
      due += 1 / rate;
    }
    at.now += DT;
    said = m.step(DT, at.now) ?? said;
  }
  return said;
}

test("tiredness grows with the length of the rush", () => {
  for (const [seconds, rate, after] of [
    [6, 10, "idle"],
    [13, 10, "pant"],
    [23, 10, "collapse"],
    [25, 5, "pant"], // ordinary writing gets there too
    [44, 5, "collapse"],
    [120, 2, "idle"],
  ]) {
    const m = new Mood();
    const at = { now: 0 };
    assert.equal(run(m, at, seconds, rate), null, "no rest while typing");
    let said = null;
    while (!said) {
      at.now += DT;
      said = m.step(DT, at.now);
    }
    assert.equal(said, after, `${seconds} s at ${rate} keys a second`);
  }
});

test("short pauses in a text do not undo the tiredness", () => {
  const m = new Mood();
  const at = { now: 0 };
  for (let i = 0; i < 12; i++) {
    run(m, at, 5, 5);
    run(m, at, 1.2, 0);
  }
  assert.ok(m.tired >= COLLAPSE_AT, `${m.tired}`);
});

test("one key ends a collapse and goes straight back to the same work", () => {
  const m = new Mood();
  const at = { now: 0 };
  run(m, at, 25, 10);
  assert.equal(run(m, at, 4, 0), "collapse");
  assert.equal(m.press(at.now), "fast");
  assert.equal(m.step(DT, at.now + DT), null);
});

test("without typing it recovers", () => {
  const m = new Mood();
  const at = { now: 0 };
  run(m, at, 25, 10);
  run(m, at, 5, 0);
  assert.ok(m.tired > PANT_AT && m.tired < 25);
  run(m, at, 40, 0);
  assert.equal(m.tired, 0);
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
