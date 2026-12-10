import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";

const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

// The keyboard fills the gauge and the mouse hits and pets; neither reaches into the other.
test("petting has no way to the gauge", () => {
  for (const f of ["src/main.ts", "src/dev-mock.ts", "src-tauri/src/lib.rs", "src-tauri/src/rage.rs"])
    assert.doesNotMatch(src(f), /pet_rage|fn pet\(|Rage::pet/, f);
});

test("the gauge is told only the keys typed", () => {
  const rage = src("src-tauri/src/rage.rs");
  assert.match(rage, /pub fn step\(&mut self, now: Duration, typed: u64, running: bool\)/);
  assert.equal(rage.match(/pub fn \w+\(&mut self[^)]*\)/g).length, 1, "the gauge has one way in");
});
