# Development

Paths and commands are relative to the repository root.

You need [Node.js](https://nodejs.org), [pnpm](https://pnpm.io), [Rust](https://rustup.rs) and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
pnpm install
pnpm tauri dev                    # run
pnpm test                         # frontend tests
cd src-tauri && cargo test        # Rust tests
```

**Build**

```sh
sh src-tauri/scripts/build-macos.sh   # macOS: universal .app and .dmg
pnpm tauri build --bundles nsis       # Windows: installer
```

The macOS script needs both Rust targets (`rustup target add aarch64-apple-darwin x86_64-apple-darwin`). It re-signs the app with a code requirement based on the bundle identifier before packing the `.dmg`, so that the Input Monitoring permission survives updates.

**Release:** set `version` in `src-tauri/Cargo.toml` (the only place), run `cargo check` there to update `Cargo.lock`, add the entry to `CHANGELOG.md` (Korean) and its three-line summary to both READMEs, commit, and push a tag such as `v1.0.0`. GitHub Actions builds both installers (`Keyduck_macOS.dmg`, `Keyduck_Windows_setup.exe`; the names have no version, so the README's `releases/latest/download/` links keep working) into a draft release. Running the *Release* workflow by hand makes a test build with the installers as workflow artifacts and no release.

**Pictures:** the characters are built in code (`src/character`). `tools/render.html` (with `pnpm dev` running) draws the still pictures in `src/assets`, the app icon and the menu bar frames; `src-tauri/scripts/pack-icons.sh` packs the app icon. The first character, no longer used, is kept in `legacy/orange-character`.

**Why `com.desktrace.app`?** The app was called Desktrace before. The bundle identifier, data folder and binary keep that name, so existing counts and permissions carry over.
