[한국어](README.md) · **English**

<div align="center">

<img src="docs/images/logo.png" width="96" alt="Keyduck app icon">

# Keyduck (키덕)

**A keycap duck that counts your key presses, and goes Keyboard down when you type fast.**

<a href="https://github.com/M-Moong/keyduck/releases/latest/download/Keyduck_macOS.dmg"><img src="docs/images/download-macos-en.png" width="220" alt="Download for macOS"></a> <a href="https://github.com/M-Moong/keyduck/releases/latest/download/Keyduck_Windows_setup.exe"><img src="docs/images/download-windows-en.png" width="220" alt="Download for Windows"></a>

macOS (Apple Silicon · Intel) · Windows (64-bit)

</div>

## The characters

<div align="center">

<table>
<tr>
<td width="33%" align="center" valign="top"><img src="docs/images/char-duck.png" width="180" alt="Duck"><br><b>Duck</b><br>All swagger<br>“Didn't hurt. Quack!”</td>
<td width="33%" align="center" valign="top"><img src="docs/images/char-dog.png" width="180" alt="Puppy"><br><b>Puppy</b><br>Sunny cheerleader<br>“Woof! Let's play!”</td>
<td width="33%" align="center" valign="top"><img src="docs/images/char-cat.png" width="180" alt="Cat"><br><b>Cat</b><br>Aloof, secretly soft<br>“How dare you, human?”</td>
</tr>
</table>

</div>

<div align="center">

<img src="docs/images/hero-en.gif" width="880" alt="While you type, the duck works the keyboard and today's numbers roll up">

<sub>All numbers in the pictures are examples.</sub>

</div>

## Features

<table>
<tr>
<td width="33%" align="center" valign="top"><img src="docs/images/tired.gif" width="100%" alt="After a long rush the duck turns red, goes Keyboard down and gets up again"><br><b>Reacts to typing</b><br>Keyboard down when rushed, dozes at rest.</td>
<td width="33%" align="center" valign="top"><img src="docs/images/hit-en.gif" width="100%" alt="Hitting the duck with a palm, hammer, keycap, rubber duck and plunger"><br><b>Hitting</b><br>5 weapons; enough hits mean Mouse down.</td>
<td width="33%" align="center" valign="top"><img src="docs/images/pet-en.gif" width="100%" alt="Petting the duck with the heart hand"><br><b>Petting</b><br>It melts under your hand.</td>
</tr>
</table>

<table>
<tr>
<td width="50%" align="center" valign="top"><img src="docs/images/hourly-en.png" width="100%" alt="Today's key presses, clicks, mouse distance, top keys and the hourly chart"><br><b>Today's dashboard</b><br>Keys, clicks, mouse, hourly chart.</td>
<td width="50%" align="center" valign="top"><img src="docs/images/hits-en.png" width="100%" alt="The Records tab: hits, criticals, best combo, mouse downs, pets and favorite weapons"><br><b>Records</b><br>Combos, mouse downs, favorite weapons.</td>
</tr>
<tr>
<td width="50%" align="center" valign="top"><img src="docs/images/picture-en.png" width="100%" alt="A keycap character wearing a cat's face cut out of a photo as a sticker, next to the Style tab of the settings"><br><b>Your own keycap character</b><br>Cut out of a photo and worn as a sticker. JPEG, PNG, WebP or GIF, up to 20 MB.</td>
<td width="50%" align="center" valign="top"><img src="docs/images/menubar.gif" width="80%" alt="The menu bar keyboard breathing, typing, panting and going Keyboard down"><br><img src="docs/images/panel-en.gif" width="80%" alt="The summary panel"><br><img src="docs/images/toast-en.png" width="80%" alt="The 10,000 keystrokes popup"><br><b>Menu bar or tray</b><br><b>Keeps counting when closed.</b></td>
</tr>
</table>

### The character on your screen

Close or minimize the dashboard and your character comes out to sit over your other apps.

- It reacts to typing, and hitting, petting and healing work as before.
- Drag it to move it. Right-click to change its size (small, medium, large) or hide it. Clicks anywhere but its body go to the window behind.
- It dozes off after 2 minutes without input, and stays out of the way of full screen apps.

### Downs and marks

- **Keyboard down**: typing fills the rage gauge; when it is full the character drops flat. Instead of marks the hand swells (up to 4 stages) and, after 30 minutes without typing, goes down one stage (up to 3); the ice button, shown from stage 3, treats it.
- **Mouse down**: hit it enough with the mouse and it drops.
- **Marks**: a mouse down lies for 5 seconds and it gets up with one more plaster. A critical hit leaves a bruise where it landed. Pet it up early and it is still one.
- **Self-care**: from 5 marks a first-aid kit appears. Click it and the character patches itself up.
- **Hospital visit**: from 10 marks it is an ambulance. Click it to see the doctor.
- **Revive**: with all 12 marks it cannot get up. Press the revive button and it wakes in a beam of light with none. Keys and hits are counted meanwhile.

## Install

Use the buttons above or the [latest release](https://github.com/M-Moong/keyduck/releases/latest).

On macOS you can also install with [Homebrew](https://brew.sh). The first-launch warning is the same, so continue from step 2 below.

```sh
brew install --cask m-moong/keyduck/keyduck
```

**Why the warning?** This is made by an individual developer and is not signed with a paid certificate. All the source is public in this repository. Continue **only if you downloaded it from here**.

### macOS: get past the warning and grant permission

1. Open `Keyduck_macOS.dmg` and drag **Keyduck** into **Applications**.
2. Open Keyduck once and click **Done** on the warning (do not choose *Move to Trash*).

   <img src="docs/images/warn-mac-1-en.png" width="300" alt="Click Done on the “Keyduck” Not Opened warning">

3. In **System Settings → Privacy & Security**, under **Security**, click **Open Anyway**, confirm in the prompt that follows and enter your password. The button stays for about an hour. ([Apple's guide](https://support.apple.com/en-us/102445))

   <img src="docs/images/warn-mac-2-en.png" width="540" alt="The Open Anyway button under Security">

4. In the app click **Open System Settings** and turn on **Keyduck** under **Input Monitoring**. If the screen stays, click **Turned it on? Restart the app**.

**On macOS 14 or earlier**, instead of steps 2–3, Control-click (right-click) Keyduck in **Applications**, choose **Open**, then **Open**. This no longer works from macOS 15.

If you see **“Keyduck” is damaged and can’t be opened**, download the file again first. If it persists, run the command below in Terminal. It removes macOS's download check for this app, so use it only on a file from this repository.

```sh
xattr -dr com.apple.quarantine /Applications/Keyduck.app
```


### Windows: get past SmartScreen

1. Run `Keyduck_Windows_setup.exe`. If Edge blocks the download, choose **…** → **Keep** in the downloads list, then **Show more** → **Keep anyway** if asked.
2. On **Windows protected your PC** (SmartScreen), click **More info**.

   <img src="docs/images/warn-win-1-en.png" width="420" alt="Click More info on Windows protected your PC">

3. Click **Run anyway**.

   <img src="docs/images/warn-win-2-en.png" width="420" alt="Click Run anyway in the expanded dialog">

4. The installer downloads the WebView2 runtime if it is missing. Counting starts at once.

Smart App Control or a company policy can block unsigned apps entirely. ([Microsoft's explanation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation))


## Privacy

**What you type is never saved, and your input records are not sent anywhere.** The dashboard does show your last key for a moment, so **close it or flip the switch from “Watching” to “Slacking off” before sharing your screen.**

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
| How do I turn off the character on screen? | Turn off **Character on screen** in the menu bar or tray menu or in Settings, or right-click the character and choose **Hide overlay**. |
| The dashboard is open and a character is on my screen too | That is expected. The character is both in the dashboard and over your apps, and they share one state (marks, exhaustion and so on). It is on by default. |
| It disappears when I switch virtual desktops | (Windows) It may not follow you to other virtual desktops. On macOS it follows you to every Space. |
| Can I see yesterday? | No, only today (hit totals are the exception). |
| Which keys are counted? | Holding a key counts once. Modifier keys such as Shift, Control, Option, Command, Caps Lock and Fn are counted too. On Windows, Fn never reaches the computer, so it cannot be counted. |

</details>

## Changes

**v2.0.0** (2026-12-22)

- On-screen character above other apps, with a right-click menu for size, weapon and hand
- Keycap body, photo keycap characters, swollen hands with ice treatment, bruises
- Dark mode, side settings panel, Homebrew install, performance work

**v1.4.0** (2026-12-11)

- First-aid kit self-care and ambulance hospital visits, the names Keyboard down and Mouse down
- Counting switch (Watching / Slacking off), plunger, pause motions
- Punchier hits, a better tongue, clickable tabs in the Game HUD

**v1.3.0** (2026-12-10)

- New Game HUD layout (**Layout** in Settings)
- Better mark placement: they stay off the face and show even when lying down
- Marks now shrink and pop out when they move

See [CHANGELOG.md](CHANGELOG.md) (Korean).

## License

The code is under the [GNU GPL v3.0](LICENSE): anything you distribute that is built on it must be released under the GPL with full source. The Keyduck / 키덕 name, icons, character designs and pictures are **not** covered: all rights reserved ([ASSETS-LICENSE.md](ASSETS-LICENSE.md)). Version 1.0.0 was released under the MIT License.
