import assert from "node:assert/strict";
import { test } from "vitest";
import {
  greetings,
  HEAL_LINES,
  HIT_LINES,
  LINES,
  occasions,
  RAGE_LINES,
  REST_LINES,
  swollen,
  SWOLLEN_LINES,
  VISIT_LINES,
} from "../src/says.ts";

const DAY = {
  hour: 15,
  weekday: 3,
  keys: 100,
  clicks: 10,
  metres: 5,
  wheel: 3,
  minutes: 5,
  rate: 1,
  character: "duck",
};

test("lines only claim what is true now", () => {
  assert.deepEqual(occasions(DAY), ["chat", "duck", "afternoon"]);
  assert.deepEqual(occasions({ ...DAY, rate: 9, minutes: 90 }), ["rush"]);
  const busy = occasions({
    ...DAY,
    keys: 30_000,
    clicks: 1000,
    metres: 1000,
    wheel: 500,
    minutes: 50,
    rate: 4,
    top: "Backspace",
  });
  for (const s of ["many", "clicks", "far", "wheel", "long", "fast", "backspace"]) assert.ok(busy.includes(s), s);
  assert.ok(!occasions({ ...DAY, top: "KeyD.ko" }).some((s) => ["backspace", "space", "enter"].includes(s)));
});

test("greetings follow the hour and the weekday", () => {
  const at = (hour, weekday) => greetings({ hour, weekday }).slice(1);
  assert.deepEqual(
    [4, 5, 11, 14, 18, 23].map((h) => at(h, 2)[0]),
    ["night", "morning", "lunch", "afternoon", "evening", "night"],
  );
  assert.deepEqual(
    [0, 1, 2, 5, 6].map((d) => at(9, d)[1]),
    ["weekend", "monday", undefined, "friday", "weekend"],
  );
});

test("every line has both languages and appears once", () => {
  for (const i of [0, 1]) {
    const all = Object.values(LINES)
      .flat()
      .map((l) => l[i]);
    assert.ok(all.every(Boolean));
    assert.equal(new Set(all).size, all.length);
  }
  for (const [cat, lines] of Object.entries(LINES))
    for (const l of lines) for (const s of l) assert.equal(s.includes("{goal}"), cat === "near" || cat === "goal", s);
});

test("every rage, rest and visit line has both languages and fits the bubble", () => {
  const all = [
    ...Object.values(RAGE_LINES).flatMap((c) => Object.values(c)),
    ...Object.values(REST_LINES),
    ...Object.values(VISIT_LINES),
    ...Object.values(HEAL_LINES),
    ...Object.values(SWOLLEN_LINES),
  ].flat();
  assert.ok(REST_LINES.keys.length >= 12);
  for (const [ko, en] of all) assert.ok(ko && en && ko.length <= 24 && en.length <= 34, `${ko} / ${en}`);
});

test("the photo keycap speaks without any animal's cry, and the animals keep theirs", () => {
  const cry = /꽥|꽈|냥|멍|Quack|QUA|Meow|Woof/i;
  const all = (t) =>
    Object.values(t)
      .flatMap((c) => (Array.isArray(c) ? [c] : Object.values(c)))
      .flat(2);
  for (const t of [HIT_LINES.own, RAGE_LINES.own, VISIT_LINES.own]) {
    assert.ok(all(t).length);
    for (const s of all(t)) assert.ok(!cry.test(s), s);
  }
  for (const k of Object.keys(RAGE_LINES.cat)) assert.ok(RAGE_LINES.own[k].length, k);
  assert.deepEqual(occasions({ ...DAY, character: "own" }), ["chat", "afternoon"]);
  assert.ok(HIT_LINES.cat.hit.some(([ko]) => cry.test(ko)));
});

test("swollen hands take about four in ten turns, by step, and none without a swelling", () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((level) => swollen(level, 0)),
    [undefined, "sore", "sore", "puffy", "puffy"],
  );
  assert.equal(swollen(4, 0.39), "puffy");
  assert.equal(swollen(4, 0.4), undefined);
  const lines = Object.values(SWOLLEN_LINES).flat();
  for (const i of [0, 1]) assert.equal(new Set(lines.map((l) => l[i])).size, lines.length);
});
