// `pnpm release <x.y.z>`: sets the version in src-tauri/Cargo.toml, dates the CHANGELOG's [Unreleased] section,
// updates Cargo.lock and commits. It never tags or pushes; CI does that from main.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const FILES = ["src-tauri/Cargo.toml", "src-tauri/Cargo.lock", "CHANGELOG.md"];
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: "inherit" });
const fail = (why) => {
  console.error(why);
  process.exit(1);
};

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) fail("usage: pnpm release <x.y.z>");
if (execFileSync("git", ["status", "--porcelain"]).length) fail("commit your changes first");

const cargo = readFileSync(FILES[0], "utf8");
const log = readFileSync(FILES[2], "utf8");
if (log.includes(`## [${version}]`)) fail(`CHANGELOG.md already has ${version}`);
if (!/^## \[Unreleased\]\n+(?!## )\S/m.test(log)) fail("CHANGELOG.md has nothing under ## [Unreleased]");

const now = new Date();
const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
writeFileSync(FILES[0], cargo.replace(/^version = ".*"$/m, `version = "${version}"`));
writeFileSync(FILES[2], log.replace("## [Unreleased]", `## [Unreleased]\n\n## [${version}] — ${date}`));
run("cargo", "check", "--manifest-path", FILES[0]);
run("git", "add", ...FILES);
run("git", "commit", "-m", `chore: release v${version}`);
