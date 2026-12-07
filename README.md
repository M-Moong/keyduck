# Keyduck (키덕)

Counts daily keyboard presses, mouse clicks, mouse movement distance and wheel turns. Besides these totals it stores how many times each key was pressed in each hour, only on this computer: never what you type, the order or exact times, and nothing is sent over the network.

## Run

```sh
pnpm install
pnpm tauri dev
```

## Build

```sh
pnpm tauri build
```

On macOS, run `src-tauri/scripts/resign-macos.sh` after the build so that the Input Monitoring permission stays valid for the new version. The app was called Desktrace before: the bundle identifier, the data folder and the binary keep that name so that counts and permissions carry over.

## Character pictures and icons

The three characters are built in code (`src/character`). The still pictures in `src/assets`, the app icon and the menu bar frames are renders of them: `tools/render.html` draws them, and `src-tauri/scripts/pack-icons.sh` packs the app icon for macOS and Windows.

The first character, which is no longer used, is kept in `legacy/orange-character`.
