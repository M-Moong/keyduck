// Drives the real app (the e2e build, see src-tauri/scripts/build-e2e-macos.sh) through its embedded WebDriver server.
// The build has its own identifier, so its data folder is not the one of the Keyduck you use, and its window is off screen.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const app = join(root, "src-tauri/target/e2e/debug/desktrace");
const data = join(homedir(), "Library/Application Support/com.desktrace.app.e2e"); // identifier in tauri.e2e.conf.json
export const shots = join(root, "e2e/shots");

export const config = {
  runner: "local",
  specs: [join(root, "e2e/specs/*.e2e.mjs")],
  maxInstances: 1,
  capabilities: [{ browserName: "tauri", "tauri:options": { application: app } }],
  services: [["@wdio/tauri-service", { appBinaryPath: app, embeddedPort: 4455 }]],
  framework: "mocha",
  mochaOpts: { timeout: 15000 },
  reporters: [["spec", { onlyFailures: true, showPreface: false }]],
  logLevel: "error",
  onPrepare() {
    rmSync(data, { recursive: true, force: true }); // every run starts from empty counts
    if (process.env.E2E_SHOT) {
      rmSync(shots, { recursive: true, force: true });
      mkdirSync(shots, { recursive: true });
    }
  },
  // E2E_SHOT=1: a small PNG (about 400 px wide) per test, in e2e/shots. macOS sips does the scaling.
  async afterTest(test) {
    if (!process.env.E2E_SHOT) return;
    const file = join(shots, `${test.title.replace(/\W+/g, "-")}.png`);
    await browser.saveScreenshot(file);
    execFileSync("sips", ["--resampleWidth", "400", file], { stdio: "ignore" });
  },
  onComplete() {
    if (process.env.E2E_SHOT) console.log(`shots: ${readdirSync(shots).length} in e2e/shots`);
  },
};
