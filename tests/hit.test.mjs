import assert from "node:assert/strict";
import { test } from "vitest";
import { CRIT, DOWN, GRUDGE, Hits, KO_MAX, KO_MIN, WEAPONS } from "../src/character/hit.ts";
import { DOWN_S } from "../src/character/wounds.ts";
import { DICT } from "../src/i18n.ts";
import { HIT_LINES, LINES } from "../src/says.ts";

// Rolls in the order asked: first the critical, then the dodge.
const rolls =
  (...r) =>
  () =>
    r.shift() ?? 0.99;
const plain = (h, now, who = "dog") => h.hit(now, who, rolls(0.99, 0.99));

test("the KO comes at 30 to 50, drawn at the start and again after getting up", () => {
  assert.deepEqual([KO_MIN, KO_MAX], [30, 50]);
  assert.deepEqual([new Hits(() => 0).koAt, new Hits(() => 0.999999).koAt], [30, 50]);
  const h = new Hits(rolls(0.75, 0, 0.5));
  const at = h.koAt;
  assert.deepEqual([at, h.wobblyAt, h.starsAt], [45, 15, 30]);
  for (let i = 0; i < at; i++) plain(h, 0);
  assert.equal(h.koAt, at); // kept until it is up
  h.step(DOWN, 0.1);
  assert.equal(h.koAt, 30);
  for (let i = 0; i < 30; i++) plain(h, 20);
  h.reset(); // petted up
  assert.equal(h.koAt, 40);
  h.reset(); // petted while standing: no new draw
  assert.equal(h.koAt, 40);
});

test("a critical is 1%, however long the combo", () => {
  const h = new Hits();
  for (let i = 0; i < 5; i++) plain(h, i * 0.1);
  assert.equal(CRIT, 0.01);
  assert.deepEqual([h.hit(1, "dog", rolls(0.009)).outcome, h.hit(1.1, "dog", rolls(0.011)).outcome], ["crit", "hit"]);
});

test("a critical cannot be dodged, blocked or countered, not even by the cat on its guard", () => {
  // The dodge roll of 0 would be a miss or a block for any other blow.
  for (const who of ["duck", "dog", "cat"]) assert.equal(new Hits().hit(0, who, rolls(0, 0)).outcome, "crit");
  const h = new Hits();
  for (let i = 0; i < h.koAt; i++) plain(h, 0);
  h.step(DOWN, 0.1);
  assert.ok(h.grudge);
  assert.equal(h.hit(DOWN + 0.1, "cat", rolls(0, 0)).outcome, "crit");
});

test("hits in a row go from fine to wobbly, stars and KO", () => {
  const h = new Hits();
  const seen = [];
  for (let i = 1; i <= h.koAt; i++) {
    const r = plain(h, i * 0.2);
    assert.equal(r.combo, i);
    assert.equal(r.ko, i === h.koAt);
    seen.push(h.dizzy);
  }
  assert.deepEqual(
    [seen[h.wobblyAt - 2], seen[h.wobblyAt - 1], seen[h.starsAt - 1], seen[h.koAt - 1]],
    ["fine", "wobbly", "stars", "ko"],
  );
});

test("a pause ends the combo and the dizziness wears off by itself", () => {
  const h = new Hits();
  for (let i = 0; i < h.starsAt; i++) plain(h, i * 0.02);
  for (let t = 2; t < 6; t += 0.1) h.step(t, 0.1);
  assert.equal(h.dizzy, "fine");
  assert.equal(plain(h, 6).combo, 1);
});

test("up again after the KO, forgiving after the grudge, at once when petted", () => {
  const h = new Hits();
  for (let i = 0; i < h.koAt; i++) plain(h, 0);
  assert.equal(h.step(DOWN - 0.1, 0.1), null);
  assert.equal(h.step(DOWN, 0.1), "up");
  assert.ok(h.grudge);
  assert.equal(h.step(DOWN + GRUDGE - 0.1, 0.1), null);
  assert.equal(h.step(DOWN + GRUDGE, 0.1), "calm");
  for (let i = 0; i < h.koAt; i++) plain(h, 20);
  h.reset();
  assert.ok(!h.grudge && !h.down);
});

// The cat, knocked out and up again, at time 30.
const sulking = () => {
  const h = new Hits();
  for (let i = 0; i < h.koAt; i++) h.hit(25, "cat", rolls(0.99, 0.99));
  h.step(25 + DOWN, 0.1);
  return h;
};

// Numbers that repeat from run to run.
const seeded = (n) => () => (n = (n * 48271) % 2147483647) / 2147483647;

test("hit however much, the grudge ends 7 seconds after getting up", () => {
  const h = sulking();
  const random = seeded(7);
  let calm = 0;
  for (let t = 30; t < 40 && !calm; t += 0.1) {
    h.daze = 0; // a new knockout would be a new grudge
    h.hit(t, "cat", random);
    if (h.step(t, 0.1) === "calm") calm = t;
  }
  assert.ok(Math.abs(calm - 30 - GRUDGE) < 0.15, `calm at ${calm}`);
});

test("sulking it blocks a quarter and counters 12%, never dodges and never counters twice in a row", () => {
  const h = sulking();
  const random = seeded(11);
  const n = { block: 0, counter: 0, hit: 0, miss: 0, crit: 0 };
  let last = "";
  let free = 0;
  for (let i = 0; i < 100_000; i++) {
    h.daze = 0; // no knockout in between
    const { outcome } = h.hit(30, "cat", random);
    assert.ok(!(last === "counter" && outcome === "counter"));
    if (last !== "counter") free++;
    n[outcome]++;
    last = outcome;
  }
  assert.equal(n.miss, 0);
  assert.ok(Math.abs(n.block / 100_000 - 0.25) < 0.01, `block ${n.block}`);
  assert.ok(Math.abs(n.counter / free - 0.12) < 0.01, `counter ${n.counter}`);
});

test("at peace it counters 4% and dodges 12%", () => {
  const outcome = (r) => new Hits().hit(0, "cat", rolls(0.99, r)).outcome;
  assert.deepEqual(
    [outcome(0.039), outcome(0.041), outcome(0.159), outcome(0.161)],
    ["counter", "miss", "miss", "hit"],
  );
});

test("the counter just given is carried to another window", () => {
  const h = sulking();
  assert.equal(h.hit(30, "cat", rolls(0.99, 0.3)).outcome, "counter");
  const other = new Hits();
  other.load(100, h.save(30));
  assert.equal(other.hit(100, "cat", rolls(0.99, 0.3)).outcome, "hit");
});

test("the cat on its guard blocks and strikes back far more", () => {
  const outcome = (h, r) => h.hit(30, "cat", rolls(0.99, r)).outcome;
  assert.equal(outcome(new Hits(), 0.3), "hit");
  const guard = sulking();
  assert.deepEqual([outcome(guard, 0.2), outcome(guard, 0.3), outcome(guard, 0.5)], ["block", "counter", "hit"]);
  // The others never block or strike back.
  for (const who of ["duck", "dog"])
    for (let r = 0; r < 1; r += 0.01)
      assert.ok(["miss", "hit"].includes(new Hits().hit(0, who, rolls(0.99, r)).outcome));
});

test("every character has its own lines for everything, in both languages", () => {
  const cats = Object.keys(HIT_LINES.duck);
  for (const who of ["duck", "dog", "cat"]) {
    for (const cat of cats) assert.ok(cat in HIT_LINES[who], `${who} ${cat}`);
    for (const lines of Object.values(HIT_LINES[who])) assert.ok(lines.length >= 3);
  }
  const all = [...Object.values(LINES), ...["duck", "dog", "cat"].flatMap((w) => Object.values(HIT_LINES[w]))].flat(); // own reuses these
  for (const i of [0, 1]) assert.equal(new Set(all.map((l) => l[i])).size, all.length);
});

test("a KO by hitting lasts 5 seconds, a keyboard down 10", () => {
  assert.equal(DOWN, 5);
  assert.equal(DOWN_S, 10);
  const h = new Hits();
  for (let i = 0; i < h.koAt; i++) plain(h, 0);
  assert.ok(h.down);
  assert.equal(h.step(4.9, 0.1), null);
  assert.ok(h.down);
  assert.equal(h.step(5, 0.1), "up");
});

test("lying down, a hit only counts as a hit: no critical, combo or KO, and no longer on the floor", () => {
  const h = new Hits();
  let ko;
  for (let i = 0; i < h.koAt; i++) ko = plain(h, 0);
  assert.ok(ko.ko);
  const combo = h.combo;
  for (let t = 1; t < 4.5; t += 0.5) {
    // Rolls that would be a miss and a critical when standing.
    const r = h.hit(t, "cat", rolls(0, 0));
    assert.deepEqual(r, { outcome: "down", combo: 0, ko: false });
  }
  assert.equal(h.combo, combo);
  assert.equal(h.dizzy, "ko");
  assert.equal(h.step(4.9, 0.1), null);
  assert.equal(h.step(5, 0.1), "up");
});

test("the weapons are in order, and records of the bare hand go on as the palm's", () => {
  assert.deepEqual([...WEAPONS], ["hand", "hammer", "cap", "rubber", "plunger"]);
  assert.equal(DICT.ko.hand, "손바닥");
});

test("petting has lines for the first time, a long go, making up and any other, at least 12 each", () => {
  for (const who of ["duck", "dog", "cat"]) {
    const n = ["pet", "petfirst", "petlong", "makeup"].reduce((sum, k) => sum + HIT_LINES[who][k].length, 0);
    assert.ok(n >= 12, `${who} ${n}`);
    assert.equal(HIT_LINES[who].up.length, 3, `${who} gets up three ways`);
  }
});
