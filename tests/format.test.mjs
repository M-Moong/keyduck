import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, vi } from "vitest";

vi.stubGlobal("matchMedia", () => ({ matches: false })); // shared.ts asks at import
const { compare, distance, keyLabel, ROUTE_M, state, wheelTurns } = await import("../src/shared.ts");

const text = (n) =>
  n.value.toLocaleString("en-US", { minimumFractionDigits: n.digits, maximumFractionDigits: n.digits });

test("whole numbers have no trailing .0", () => {
  assert.equal(text(wheelTurns(79)), "79");
  assert.equal(text(wheelTurns(78.96)), "79");
  assert.equal(text(wheelTurns(45.4)), "45.4");
  assert.equal(text(wheelTurns(123.4)), "123");
  assert.equal(text(distance(5)), "5");
  assert.equal(text(distance(5.5)), "5.5");
  assert.equal(text(distance(2000)), "2");
  assert.equal(text(distance(1500)), "1.50");
  assert.match(compare(ROUTE_M), /(^|[^.\d])1([^.\d]|$)/);
});

test("Space and Enter keep their English names in both languages", () => {
  for (const lang of ["en", "ko"]) {
    state.lang = lang;
    assert.deepEqual(["Space", "Enter", "NumpadEnter"].map(keyLabel), ["Space", "Enter", "Enter"]);
  }
});

// The ranking joins these in Rust (shown_as in stats.rs); any other pair of keys with one name would get two rows.
test("ranked keys share a name on screen only where the ranking joins them", () => {
  const rust = readFileSync("src-tauri/src/stats.rs", "utf8");
  const codes = [...rust.match(/KEY_CODES: &\[&str\] = &\[([^\]]*)\]/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  for (const lang of ["en", "ko"]) {
    state.lang = lang;
    const rows = new Set(
      codes.map((c) => {
        const side = c.replace(/^(Alt|Control|Meta|Shift)Right$/, "$1Left");
        return lang === "en" ? side.replace(/\.en$/, "") : side;
      }),
    );
    assert.equal(new Set([...rows].map(keyLabel)).size, rows.size, lang);
    assert.deepEqual(new Set(codes.map(keyLabel)), new Set([...rows].map(keyLabel)), lang);
  }
});
