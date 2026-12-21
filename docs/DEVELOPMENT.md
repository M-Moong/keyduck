# Development

Paths and commands are relative to the repository root.

You need [Node.js](https://nodejs.org) (version in `.node-version`), [pnpm](https://pnpm.io), [Rust](https://rustup.rs) (version in `rust-toolchain.toml`) and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
pnpm install
pnpm tauri dev                    # run
pnpm check                        # format, lint, types, clippy, frontend and Rust tests
pnpm test                         # frontend tests only (Vitest)
pnpm ui                           # screen checks in headless WebKit (see below)
pnpm e2e                          # drives the real app (see below)
```

**Screen tests** (`ui/`, Playwright, headless WebKit). `pnpm ui` serves the page with Vite on port 1485, with `src/dev-mock.ts` answering the Tauri calls, so no app is built and no window opens. Layout, characters, marks and the motion panel are checked here. Once per machine: `pnpm exec playwright install webkit`. `E2E_SHOT=1` leaves pictures in `ui/shots`, `E2E_TABLE=1` prints the measured numbers. `ui/rig-audit.spec.mjs` plays every motion on every character (dashboard and overlay, also with swollen hands) and measures face parts, hands and feet against the skinned body; it takes about 1.5 min (`AUDIT=full`: twice the moments) and its exceptions, with reasons, are in `ui/audit-lib.mjs`. Run it after adding a motion. CI does not run them.

**End-to-end tests** (`e2e/`, WebdriverIO + `@wdio/tauri-service`, macOS). `pnpm e2e` builds a test app (`src-tauri/scripts/build-e2e-macos.sh`: `e2e` Cargo feature = embedded WebDriver server, `src-tauri/tauri.e2e.conf.json`) and runs `e2e/specs/*.e2e.mjs` against it. It prints only failures and a pass/fail summary; `E2E_SHOT=1 pnpm e2e` also leaves a 400 px PNG per test in `e2e/shots`. The test app never touches your running Keyduck: it has its own identifier, `com.desktrace.app.e2e`, so its own data folder (emptied at every run), and its window is fully transparent, click-through and never takes focus. The `e2e` feature and the config are not part of release builds, and CI does not run them.

**Build**

```sh
sh src-tauri/scripts/build-macos.sh   # macOS: universal .app and .dmg
pnpm tauri build --bundles nsis       # Windows: installer
```

The macOS script needs both Rust targets (`rustup target add aarch64-apple-darwin x86_64-apple-darwin`). It re-signs the app with a code requirement based on the bundle identifier before packing the `.dmg`, so that the Input Monitoring permission survives updates.

**Release:** keep user-facing changes under `## [Unreleased]` in `CHANGELOG.md` (Korean) and add the three-line summary to both READMEs. On a clean dev, `pnpm release <x.y.z>` sets the version in `src-tauri/Cargo.toml` (the only place), dates that section, updates `Cargo.lock` and commits `chore: release vX.Y.Z`; it does not tag or push. Then move main to dev and push. When main is pushed with a version in `src-tauri/Cargo.toml` that has no published release, the *Release* workflow audits dependencies, runs `pnpm check`, builds both installers (`Keyduck_macOS.dmg`, `Keyduck_Windows_setup.exe`; the names have no version, so the README's `releases/latest/download/` links keep working), checks the Windows installer, tags `vX.Y.Z`, publishes the release with that version's `CHANGELOG.md` notes and puts the update files on GitHub Pages. Any failure stops it before anything is published. Do not push tags by hand. Running the *Release* workflow by hand makes a test build with the installers as workflow artifacts and no release.

**Pictures:** the characters are built in code (`src/character`). `tools/render.html` (with `pnpm dev` running) draws the still pictures in `src/assets`, the app icon and the menu bar frames; `src-tauri/scripts/pack-icons.sh` packs the app icon.

**Why `com.desktrace.app`?** The app was called Desktrace before. The bundle identifier, data folder and binary keep that name, so existing counts and permissions carry over.
