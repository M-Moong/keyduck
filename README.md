<div align="center">

**English** · [한국어](README.ko.md)

<img src="src-tauri/icons/128x128.png" width="96" alt="Keyduck icon">

# Keyduck (키덕)

**A keycap duck that counts your key presses, and wears itself out when you type fast.**

<img src="docs/images/hero-en.gif" width="880" alt="The Keyduck dashboard while typing: the duck works the keyboard and today's numbers roll up">

### [Download for macOS or Windows](https://github.com/M-Moong/keyduck/releases/latest)

</div>

## Why Keyduck

Keyduck counts how much you used your keyboard and mouse today: key presses, clicks, mouse distance and wheel turns. The fun part is who does the counting.

- **A 3D keycap character that works with you.** Duck, puppy or cat. It types along, shows off when you speed up, pants after a long rush and finally collapses.
- **A living menu bar keyboard.** The tiny icon breathes, blinks, presses its keys as you type and melts when you overdo it.
- **Your own face on a keycap.** Put any picture on the character.
- **A party every 10,000 keys.**
- **Your typing stays yours.** Only totals are saved, on your computer. Nothing is sent over the network.

<div align="center">

<img src="docs/images/tired.gif" width="360" alt="The duck, red and steaming after a long rush, collapses and later gets up again">

</div>

## Install and first launch

Download from the [latest release](https://github.com/M-Moong/keyduck/releases/latest).

**macOS** (Apple Silicon and Intel)

1. Open the `.dmg` and drag **Keyduck** into **Applications**.
2. Open Keyduck.
3. macOS asks for **Input Monitoring**. Keyduck cannot count without it. Click **Open System Settings** in the app, or go to **System Settings → Privacy & Security → Input Monitoring**, and turn on **Keyduck**.
4. If the app still says it is waiting, click **Restart the app**. Counting starts by itself.

**Windows** (64-bit)

1. Run the `-setup.exe` installer. If your computer lacks Microsoft's WebView2 runtime, the installer downloads it.
2. Open Keyduck. There is no permission screen; counting starts at once.

### If your computer warns you the first time

Keyduck is not signed with a paid Apple or Microsoft certificate, so the first launch of a downloaded copy is stopped. Only continue if you downloaded it from this repository's releases page.

- **macOS:** try to open Keyduck once and close the warning (do not choose *Move to Trash*). Then open **System Settings → Privacy & Security**, scroll to **Security**, click **Open Anyway** and enter your password. The button is there for about an hour after you tried to open the app. ([Apple's guide](https://support.apple.com/guide/mac-help/mh40616/mac))
- **Windows:** on **Windows protected your PC**, click **More info**, then **Run anyway**. Smart App Control on Windows 11, or a company policy, can block unsigned apps with no way to continue. ([Microsoft's explanation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation))

## The screens

### Dashboard

<img src="docs/images/dashboard-en.png" width="880" alt="Dashboard with today's key presses, clicks, wheel turns, mouse distance, top keys and the hourly chart">

- **Key presses today**, the time counting started today, and a bar toward the next 10,000.
- **Clicks**, split into left, right and wheel button.
- **Wheel turns.** This is an estimate. Scrolling on a trackpad counts too.
- **Mouse moved**, also an estimate, compared with a football field (or, if you really travel, Seoul to Busan).
- **Most pressed today:** your top three keys.
- **Counting / Pause** under the character. The character says a few words now and then. Click it to make it wobble, drag it to turn it.

Numbers start again at midnight. The window follows your system's light or dark appearance.

### Hourly chart

<img src="docs/images/hourly-en.png" width="880" alt="Hovering the 2 PM bar shows its key presses and the three most pressed keys">

Each bar is one hour of key presses and clicks together; the current hour is highlighted. Hover a bar (or move to it with Tab) to see that hour's key presses and its three most pressed keys.

### Menu bar or tray icon

<div align="center">

<img src="docs/images/menubar.gif" width="320" alt="The menu bar keyboard breathing, blinking, typing, panting, collapsing and pausing">

</div>

A small keyboard lives in the macOS menu bar or the Windows tray. It breathes and blinks while you rest, presses its keys as you type, pants after a long rush, turns into a smoking puddle after a very long one, and closes its eyes while counting is paused. On macOS it holds still when **Reduce Motion** is on.

**Closing the window does not quit Keyduck.** It keeps counting, and you get the window back from this icon.

### Left click: the summary panel

<div align="center">

<img src="docs/images/panel-en.gif" width="360" alt="The small panel: a keycap character bounces with each key while the count rises">

</div>

Today's key presses, the 10,000 bar, clicks, wheel turns and mouse distance, with your character as a squishy keycap. Click the card to open the dashboard, or the gear for settings. Press Esc or click elsewhere to close it.

### Right click: the menu

- Today's key presses, clicks, mouse distance and wheel turns
- **Pause** / **Resume**
- **Open dashboard**
- **Settings**
- **Quit**, which is how you stop Keyduck completely

### Milestone toast

<div align="center">

<img src="docs/images/toast-en.png" width="388" alt="A popup that says 10,000 keystrokes">

</div>

Every 10,000 key presses in a day, a small card appears at the top right of the screen your pointer is on, and the character celebrates. It does not take the keyboard away from what you are typing. It leaves after a few seconds; click it to open the dashboard, or × to close it.

## The characters

<img src="docs/images/characters-en.gif" width="880" alt="Choosing the puppy, the cat and the duck again in settings">

| You | The character |
| --- | --- |
| Type slowly, normally or fast | Has different moves for each pace |
| Rest | Breathes, looks around, fidgets, and in the end falls asleep |
| Stop after a long rush | Pants |
| Stop after a very long rush | Gives up and collapses in one of several ways. One key press brings it back |
| Pause counting | Sits down with the keyboard and enjoys the break |
| Reach 10,000 keys | Celebrates |

Tiredness builds up with fast typing, more slowly with normal typing, and wears off during breaks. If your system asks for reduced motion, the character is much calmer.

## Your own picture as the face

<img src="docs/images/picture-en.png" width="880" alt="A picture of a fried egg used as the duck's face, with size and position sliders">

In **Settings**, click **Choose picture**, then adjust **Size**, **Left and right** and **Up and down**. **Normal face** brings the original back. JPEG, PNG, WebP and GIF work (a GIF does not move), up to 20 MB. iPhone HEIC photos work on macOS and usually not on Windows. A shrunk copy is saved on your computer.

## Settings

<img src="docs/images/settings-en.png" width="880" alt="The settings page">

| Setting | What it does |
| --- | --- |
| Language | 한국어 or English. At first it follows your system language |
| Character | Duck, Puppy or Cat |
| Your own picture as the face | See above |
| Milestone celebrations | Turns the 10,000-key popup and message on or off |
| Send test notification | Shows the popup once |

## Privacy

- Saved: **per-key totals per hour, on this computer only**, together with the hourly totals of key presses, clicks, mouse distance and wheel turns, the time counting first started each day, your settings and your picture.
- **Never saved: the text you type, the order of keys or the exact time of any key press.**
- **Nothing is sent over the network.**

The data is in one folder. Quit Keyduck and delete the folder to erase everything:

- macOS: `~/Library/Application Support/com.desktrace.app`
- Windows: `%APPDATA%\com.desktrace.app`

## FAQ and troubleshooting

**The numbers do not move on macOS.**
Check that Keyduck is on under **System Settings → Privacy & Security → Input Monitoring**, then restart the app. If it is on and still nothing is counted, remove Keyduck from that list with the − button, open the app and allow it again. Also check that counting is not paused.

**I closed the window. Where is it?**
Click the keyboard icon in the menu bar or tray, click the Dock icon on macOS, or just open Keyduck again: only one copy runs. On Windows it may be among the hidden icons behind the **^** arrow.

**How do I quit?**
Right-click the keyboard icon and choose **Quit**.

**Does it start when I log in?**
Keyduck has no setting for that.

**Can I see yesterday?**
Not in the app. Keyduck shows today only.

**Which keys are counted?**
Holding a key down counts once. On macOS, Shift, Control, Option, Command and Caps Lock are not counted. On Windows they are part of the total but not of the key ranking. Function keys and the number pad may count toward the total without appearing in the ranking.

**Why are wheel turns and distance only estimates?**
Mice and trackpads differ, and the system does not report real turns or centimetres. On Windows, a high-resolution wheel that reports less than one notch at a time is not counted.

**How do I uninstall?**
Quit, delete the app (on Windows, uninstall it from Settings), then delete the data folder above.

## Development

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

**Release:** set `version` in `src-tauri/Cargo.toml` (the only place), run `cargo check` there to update `Cargo.lock`, add the entry to `CHANGELOG.md`, commit, and push a tag such as `v1.0.0`. GitHub Actions builds both installers into a draft release. Running the *Release* workflow by hand makes a test build with the installers as workflow artifacts and no release.

**Pictures:** the characters are built in code (`src/character`). `tools/render.html` (with `pnpm dev` running) draws the still pictures in `src/assets`, the app icon and the menu bar frames; `src-tauri/scripts/pack-icons.sh` packs the app icon. The first character, no longer used, is kept in `legacy/orange-character`.

**Why `com.desktrace.app`?** The app was called Desktrace before. The bundle identifier, data folder and binary keep that name, so existing counts and permissions carry over.

## License

The code is under the [MIT License](LICENSE). The Keyduck / 키덕 name, the icons, the character designs and the pictures are **not**: see [ASSETS-LICENSE.md](ASSETS-LICENSE.md).
