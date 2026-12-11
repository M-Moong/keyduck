// Screen checks (`pnpm ui`): the Vite page in headless WebKit, with src/dev-mock.ts answering the Tauri calls. No app build.
import { defineConfig } from "@playwright/test";

const url = "http://localhost:1485"; // 1480 belongs to `pnpm dev`

export default defineConfig({
  testDir: "ui",
  outputDir: "ui/shots/results",
  fullyParallel: true,
  timeout: 120_000,
  reporter: "dot",
  use: {
    browserName: "webkit",
    headless: true,
    baseURL: url,
    viewport: { width: 880, height: 712 },
    deviceScaleFactor: 2,
  }, // the page of the 880x740 app window on a Mac screen
  webServer: { command: "pnpm exec vite --port 1485 --strictPort", url, reuseExistingServer: false },
});
