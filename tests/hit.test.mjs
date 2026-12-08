import assert from "node:assert/strict";
import { test } from "node:test";
import { CRIT, DOWN, GRUDGE, Hits, KO_AT, STARS_AT, WOBBLY_AT } from "../src/character/hit.ts";
import { HIT_LINES, LINES } from "../src/says.ts";

// Rolls in the order asked: first the dodge, then the critical.
const rolls = (...r) => () => r.shift() ?? 0.99;
const plain = (h, now, who = "dog") => h.hit(now, who, false, rolls(0.99, 0.99));

test("a critical is 3% on the body and 5% on the head", () => {
  assert.deepEqual(CRIT, { body: 0.03, head: 0.05 });
  const at = (head, r) => new Hits().hit(0, "dog", head, rolls(0.99, r)).outcome;
  assert.deepEqual([at(false, 0.029), at(false, 0.031), at(true, 0.049), at(true, 0.051)], ["crit", "hit", "crit", "hit"]);
});

test("hits in a row go from fine to wobbly, stars and KO", () => {
  const h = new Hits();
  const seen = [];
  for (let i = 1; i <= KO_AT; i++) {
    const r = plain(h, i * 0.2);
    assert.equal(r.combo, i);
    assert.equal(r.ko, i === KO_AT);
    seen.push(h.dizzy);
  }
  assert.deepEqual([seen[WOBBLY_AT - 2], seen[WOBBLY_AT - 1], seen[STARS_AT - 1], seen[KO_AT - 1]], ["fine", "wobbly", "stars", "ko"]);
});

test("a pause ends the combo and the dizziness wears off by itself", () => {
  const h = new Hits();
  for (let i = 0; i < STARS_AT; i++) plain(h, i * 0.2);
  for (let t = 2; t < 6; t += 0.1) h.step(t, 0.1);
  assert.equal(h.dizzy, "fine");
  assert.equal(plain(h, 6).combo, 1);
});

test("up again after the KO, forgiving after the grudge, at once when petted", () => {
  const h = new Hits();
  for (let i = 0; i < KO_AT; i++) plain(h, 0);
  assert.equal(h.step(DOWN - 0.1, 0.1), null);
  assert.equal(h.step(DOWN, 0.1), "up");
  assert.ok(h.grudge);
  assert.equal(h.step(GRUDGE, 0.1), "calm");
  for (let i = 0; i < KO_AT; i++) plain(h, 20);
  h.reset();
  assert.ok(!h.grudge && !h.down);
});

test("the cat on its guard blocks and strikes back far more", () => {
  const outcome = (h, r) => h.hit(30, "cat", false, rolls(r, 0.99)).outcome;
  assert.equal(outcome(new Hits(), 0.3), "hit");
  const guard = new Hits();
  for (let i = 0; i < KO_AT; i++) guard.hit(25, "cat", false, rolls(0.99, 0.99));
  guard.step(25 + DOWN, 0.1);
  assert.deepEqual([outcome(guard, 0.3), outcome(guard, 0.6), outcome(guard, 0.8)], ["block", "counter", "hit"]);
  // The others never block or strike back.
  for (const who of ["duck", "dog"]) for (let r = 0; r < 1; r += 0.01) assert.ok(["miss", "hit"].includes(new Hits().hit(0, who, false, rolls(r, 0.99)).outcome));
});

test("every character has its own lines for everything, in both languages", () => {
  const cats = Object.keys(HIT_LINES.duck);
  for (const who of ["duck", "dog", "cat"]) {
    for (const cat of cats) assert.ok(cat in HIT_LINES[who], `${who} ${cat}`);
    for (const lines of Object.values(HIT_LINES[who])) assert.ok(lines.length >= 3);
  }
  const all = [...Object.values(LINES), ...Object.values(HIT_LINES).flatMap(Object.values)].flat();
  for (const i of [0, 1]) assert.equal(new Set(all.map((l) => l[i])).size, all.length);
});
