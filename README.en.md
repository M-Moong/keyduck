[한국어](README.md) · **English**

<div align="center">

<img src="docs/images/logo.png" width="96" alt="Keyduck app icon">

# Keyduck (키덕)

**A keycap duck that counts your key presses, and wears itself out when you type fast.**

<a href="https://github.com/M-Moong/keyduck/releases/latest/download/Keyduck_macOS.dmg"><img src="docs/images/download-macos-en.png" width="220" alt="Download for macOS"></a>
<a href="https://github.com/M-Moong/keyduck/releases/latest/download/Keyduck_Windows_setup.exe"><img src="docs/images/download-windows-en.png" width="220" alt="Download for Windows"></a>

macOS (Apple Silicon · Intel) · Windows (64-bit)

</div>

## The characters

<div align="center">

| <img src="docs/images/char-duck.png" width="180" alt="Duck"> | <img src="docs/images/char-dog.png" width="180" alt="Puppy"> | <img src="docs/images/char-cat.png" width="180" alt="Cat"> |
| :---: | :---: | :---: |
| **Duck** | **Puppy** | **Cat** |
| All swagger. Pretends it didn't hurt and isn't tired. | A sunny cheerleader. Everything is a game. | Aloof, secretly soft, and you are the staff. The only one that blocks and paws back. |
| “Didn't hurt. Quack!” | “Woof! Let's play!” | “Meow. I'll count, just for you.” |
| “I lay down on purpose. Quack.” | “Are we playing? Woof!” | “How dare you, human?” |

</div>

<div align="center">

<img src="docs/images/hero-en.gif" width="880" alt="While you type, the duck works the keyboard and today's numbers roll up">

<sub>All numbers in the pictures are examples.</sub>

</div>

## Features

### Today's dashboard

Key presses, clicks, wheel, mouse distance, top keys and an hourly chart. Korean (ㅇ) and English (D) letters count apart, and numbers restart at midnight.

<img src="docs/images/dashboard-en.png" width="880" alt="Today's key presses, clicks, wheel turns, mouse distance, top keys and the hourly chart"> <img src="docs/images/hourly-en.png" width="880" alt="Hovering the 2 PM bar shows its key presses and top keys">

### A character that reacts to your typing

Type fast and it pants and collapses; rest and it dozes.

<img src="docs/images/tired.gif" width="317" alt="After a long rush the duck turns red, collapses and gets up again">

### Hitting and petting

Hit it with five weapons or pet it with the 3D hand. The **Hit records** tab keeps score.

<img src="docs/images/hit-en.gif" width="317" alt="Hitting the duck with a palm, fist, hammer, keycap and giant fish"> <img src="docs/images/pet-en.gif" width="317" alt="Petting the duck with the heart hand">

### Rage gauge and first aid

A full gauge means a blow-up or burnout and 20 seconds of rest. Treat the marks that pile up with the first-aid kit.

<img src="docs/images/hits-en.png" width="880" alt="The Hit records tab: hits, criticals, best combo, KOs, pets and favorite weapons">

### Menu bar or tray

A tiny keyboard moves as you type. **Closing the window does not stop the counting.** A popup celebrates every 10,000 keys in a day.

<img src="docs/images/menubar.gif" width="320" alt="The menu bar keyboard breathing, typing, panting and collapsing"> <img src="docs/images/panel-en.gif" width="360" alt="The summary panel"> <img src="docs/images/toast-en.png" width="364" alt="The 10,000 keystrokes popup">

### Your own picture as the face

Choose it in Settings. JPEG, PNG, WebP or GIF (still), up to 20 MB.

<img src="docs/images/picture-en.png" width="880" alt="A fried egg picture used as the duck's face, with size and position sliders">

## Install

Use the buttons above or the [latest release](https://github.com/M-Moong/keyduck/releases/latest). The app is unsigned, so the first launch shows a warning. Continue **only if you downloaded it from this repository**.

<details>
<summary><b>macOS: get past the warning and grant permission</b></summary>

1. Open `Keyduck_macOS.dmg` and drag **Keyduck** into **Applications**.
2. Open Keyduck once and close the “unidentified developer” warning (do not choose *Move to Trash*).
3. In **System Settings → Privacy & Security**, under **Security**, click **Open Anyway** and enter your password. The button stays for about an hour. ([Apple's guide](https://support.apple.com/guide/mac-help/mh40616/mac))
4. In the app click **Open System Settings** and turn on **Keyduck** under **Input Monitoring**. If the screen stays, click **Turned it on? Restart the app**.

</details>

<details>
<summary><b>Windows: get past SmartScreen</b></summary>

1. Run `Keyduck_Windows_setup.exe`.
2. On **Windows protected your PC** (SmartScreen), click **More info**, then **Run anyway**. Smart App Control or a company policy can block unsigned apps entirely. ([Microsoft's explanation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation))
3. The installer downloads the WebView2 runtime if it is missing. Counting starts at once.

</details>

## Privacy

**What you type is never saved, and your input records are not sent anywhere.** The dashboard does show your last key for a moment, so **close it or pause before sharing your screen.**

<details>
<summary><b>Details</b></summary>

- **Only per-key totals per hour are saved, on your computer**, along with hourly click, mouse and wheel totals, the first counting time of each day, daily hit records, settings and your picture.
- **What you type, the order of keys and the exact time of a press are never saved.**
- The network is used only to check for and download updates.
- To count Korean and English letters apart, Keyduck checks the input language at the moment of a letter key. It never reads the characters.
- While the dashboard is shown it displays the last key for about a second (memory only). **Anyone watching a screen share or recording could read a password this way.** macOS hides it during secure input, which some apps do not use; Windows shows password keys too.

</details>

## FAQ

<details>
<summary><b>Permissions, updates, data, uninstalling and more</b></summary>

| Question | Answer |
| --- | --- |
| Which permissions does it need? | Only **Input Monitoring** on macOS. Windows has no permission screen. |
| It's on but nothing counts | (macOS) Remove Keyduck from the Input Monitoring list with − and allow it again. |
| Does it update itself? | It checks after launch and every 6 hours, and offers an install button. **Check for updates** in Settings works too. |
| Where is the data? | macOS `~/Library/Application Support/com.desktrace.app`<br>Windows `%APPDATA%\com.desktrace.app` |
| How do I uninstall? | **Quit** from the menu, delete the app (on Windows, uninstall it from Settings), then delete the data folder. |
| I closed the window. Where is it? | Click the keyboard icon in the menu bar or tray, or open Keyduck again. On Windows it may hide behind **^**. |
| Can I see yesterday? | No, only today (hit totals are the exception). |
| Which keys are counted? | Holding a key counts once. macOS does not count Shift, Control, Option, Command or Caps Lock; Windows counts them in the total only. |

</details>

## Changes

**v1.3.0** (2026-12-10)

- New Game HUD layout (**Layout** in Settings)
- Better mark placement: they stay off the face and show even when lying down
- Marks now shrink and pop out when they move

**v1.2.0** (2026-12-09)

- Rage gauge with blow-ups and burnouts, the goat doctor's hospital, marks and first aid, a 3D petting hand

See [CHANGELOG.md](CHANGELOG.md) (Korean).

## License

The code is under the [GNU GPL v3.0](LICENSE): anything you distribute that is built on it must be released under the GPL with full source. The Keyduck / 키덕 name, icons, character designs and pictures are **not** covered: all rights reserved ([ASSETS-LICENSE.md](ASSETS-LICENSE.md)). Version 1.0.0 was released under the MIT License.
