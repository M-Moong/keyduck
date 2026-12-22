import assert from "node:assert/strict";
import { test } from "vitest";
import {
  add,
  bruise,
  BRUISE_DEEP,
  BRUISE_MAX,
  loadBruises,
  saveBruises,
  CALM,
  kindOf,
  KIT_AT,
  load,
  loadSwell,
  pickSpot,
  save,
  saveSwell,
  SETTLE_MS,
  settled,
  SPOTS,
  swellUp,
  wrapped,
} from "../src/character/wounds.ts";

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};

test("a care that has its own item sticks it on, the others a plaster", () => {
  // 1 ice pack, 2 bandage, 6 patch; porridge (8), meditation (9), hot spring (7), the doctor (10) and the rest
  assert.deepEqual([1, 2, 6].map(kindOf), ["ice", "bandage", "patch"]);
  assert.deepEqual([0, 3, 4, 5, 7, 8, 9, 10].map(kindOf), Array(8).fill("plaster"));
});

test("a new mark never lands on a taken spot, and the twelfth ends it", () => {
  let list = [];
  for (let i = 0; i < SPOTS.length; i++) {
    const before = list.length;
    list = add(list, i % 11);
    assert.equal(list.length, before + 1);
    assert.equal(new Set(list.map((w) => w.spot)).size, list.length);
  }
  assert.equal(list.length, 12);
  assert.ok(wrapped(list));
  assert.equal(pickSpot(list), null);
  assert.deepEqual(add(list, 0), list);
});

test("the spot is taken from the free ones by the roll", () => {
  const taken = SPOTS.slice(0, 10).map((spot) => ({ spot, kind: "plaster" }));
  assert.equal(
    pickSpot(taken, () => 0),
    "handR",
  );
  assert.equal(
    pickSpot(taken, () => 0.99),
    "tail",
  );
  assert.equal(
    pickSpot(taken.slice(0, 11), () => 0.5),
    "tail",
  );
});

test("marks are kept for each character apart and come back as saved", () => {
  const store = memory();
  const dog = add(
    add([], 2, () => 0),
    0,
    () => 0,
  );
  save(store, "dog", dog);
  assert.deepEqual(load(store, "dog"), dog);
  assert.deepEqual(load(store, "cat"), []);
  assert.deepEqual(load(store, "dog"), [
    { spot: "head", kind: "bandage" },
    { spot: "forehead", kind: "plaster" },
  ]);
});

test("a damaged save counts as none, and a spot is not taken twice", () => {
  const store = memory();
  for (const bad of ["{", "5", '[{"spot":"nose","kind":"plaster"}]', '[{"spot":"head","kind":"gold"}]', "null"]) {
    store.setItem("wounds.duck", bad);
    assert.deepEqual(load(store, "duck"), []);
  }
  store.setItem(
    "wounds.duck",
    '[{"spot":"head","kind":"ice"},{"spot":"head","kind":"plaster"},{"spot":"tail","kind":"patch"}]',
  );
  assert.deepEqual(
    load(store, "duck").map((w) => w.spot),
    ["head", "tail"],
  );
  assert.deepEqual(
    load(
      {
        getItem: () => {
          throw new Error("denied");
        },
      },
      "duck",
    ),
    [],
  );
});

test("marks saved at a spot that is gone move to the one that took its place", () => {
  const store = memory();
  store.setItem(
    "wounds.dog",
    JSON.stringify(["armL", "armR", "footL", "footR"].map((spot) => ({ spot, kind: "patch" }))),
  );
  assert.deepEqual(
    load(store, "dog").map((w) => w.spot),
    ["sideL", "sideR", "temple", "hip"],
  );
  store.setItem(
    "wounds.dog",
    '[{"spot":"footR","kind":"ice"},{"spot":"hip","kind":"patch"},{"spot":"knee","kind":"patch"}]',
  );
  assert.deepEqual(load(store, "dog"), [{ spot: "hip", kind: "ice" }]);
});

test("healing all leaves nothing saved, and the kit goes away", () => {
  const store = memory();
  let list = [];
  for (let i = 0; i < KIT_AT; i++) list = add(list, 0);
  save(store, "cat", list);
  assert.equal(load(store, "cat").length, KIT_AT);
  save(store, "cat", []);
  assert.deepEqual(load(store, "cat"), []);
});

test("swelling goes up to 4, down one step from 1-3 after a rest, once, and is kept apart from the marks", () => {
  let s = CALM;
  for (let i = 0; i < 7; i++) s = swellUp(s, 0);
  assert.equal(s.level, 4);
  assert.equal(settled(s, SETTLE_MS * 9), s); // 4 stays
  s = { level: 3, at: 0, dropped: false };
  assert.equal(settled(s, SETTLE_MS - 1), s);
  const down = settled(s, SETTLE_MS);
  assert.equal(down.level, 2);
  assert.equal(settled(down, SETTLE_MS * 9), down); // not again before the next keyboard down
  assert.equal(swellUp(down, 5).dropped, false);
  const store = memory();
  saveSwell(store, "duck", down);
  assert.deepEqual(loadSwell(store, "duck"), down);
  assert.deepEqual(load(store, "duck"), []);
  assert.equal(loadSwell({ getItem: () => "x" }, "duck"), CALM);
});

test("a bruise is never pushed out: a new place adds one, the same or a full place deepens the nearest", () => {
  const n = [0, 0, 1];
  let list = [];
  for (let i = 0; i < BRUISE_MAX; i++) list = bruise(list, [i, 0, 0], n);
  assert.equal(list.length, BRUISE_MAX);
  assert.ok(list.every((b) => b.level === 1));
  // On one: it goes deeper, up to the deepest, and stays there.
  const on = bruise(list, [3.05, 0, 0], n);
  assert.equal(on.length, BRUISE_MAX);
  assert.equal(on[3].level, 2);
  // No room: the nearest goes deeper, none is dropped.
  let full = list;
  for (let i = 0; i < 9; i++) full = bruise(full, [20, 0, 0], n);
  assert.equal(full.length, BRUISE_MAX);
  assert.deepEqual(
    full.map((b) => b.p),
    list.map((b) => b.p),
  );
  assert.equal(full[BRUISE_MAX - 1].level, BRUISE_DEEP);
  const store = memory();
  saveBruises(store, "cat", full);
  assert.deepEqual(loadBruises(store, "cat"), full);
  assert.deepEqual(loadBruises({ getItem: () => '[{"p":[1,"x",2],"n":[0,0,1]}]' }, "cat"), []);
});
