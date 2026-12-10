import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";

// release.yml and scripts/release.mjs both find sections by this shape.
test("every CHANGELOG section is [Unreleased] or [x.y.z] — date", () => {
  const heads = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").match(/^## .*/gm);
  assert.equal(heads[0], "## [Unreleased]");
  for (const h of heads.slice(1)) assert.match(h, /^## \[\d+\.\d+\.\d+\] — \d{4}-\d{2}-\d{2}$/);
});
