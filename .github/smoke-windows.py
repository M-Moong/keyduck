"""Smoke check of the installed app on a Windows runner: python smoke-windows.py <desktrace.exe>.

Starts the app, sends real (injected) input, reads the counts from its database, types accented
letters into Notepad, closes the dashboard and checks the character over the desktop, starts it a second time, uses the settings page, test toast, tray icon, panel and
menu, and takes pictures of the desktop. Exits non-zero when something is wrong.
"""
import ctypes, os, sqlite3, struct, subprocess, sys, time, winreg, zlib
from ctypes import wintypes

user32 = ctypes.windll.user32
user32.SetProcessDPIAware()
EXE = sys.argv[1]
DB = os.path.join(os.environ["APPDATA"], "com.desktrace.app", "desktrace.sqlite")
SHOTS = os.path.abspath("smoke")
os.makedirs(SHOTS, exist_ok=True)
problems = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what, flush=True)
    if not ok:
        problems.append(what)


def wait(condition, seconds):
    end = time.time() + seconds
    while not condition() and time.time() < end:
        time.sleep(0.5)
    return condition()


def title(hwnd):
    text = ctypes.create_unicode_buffer(200)
    user32.GetWindowTextW(hwnd, text, 200)
    return text.value


def main_window(pid):
    """The visible dashboard window of the app (the panel and toast windows are small or hidden)."""
    found = []

    def see(hwnd, _):
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        rect = wintypes.RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(rect))
        if owner.value == pid and user32.IsWindowVisible(hwnd) and rect.right - rect.left > 500:
            found.append(hwnd)
        return True

    user32.EnumWindows(ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)(see), 0)
    return found[0] if found else None


def key(vk, up=False, scan=None, flags=0):
    user32.keybd_event(vk, user32.MapVirtualKeyW(vk, 0) if scan is None else scan, flags | (2 if up else 0), 0)
    time.sleep(0.03)


def tap(vk, **how):
    key(vk, **how)
    key(vk, up=True, **how)


def mouse(flags, data=0, dx=0, dy=0):
    user32.mouse_event(flags, dx, dy, data, 0)
    time.sleep(0.03)


def focus(hwnd):
    key(0x12)  # a pressed Alt lets a background process take the foreground
    user32.SetForegroundWindow(hwnd)
    key(0x12, up=True)
    time.sleep(1)


def counts():
    with sqlite3.connect(DB) as db:
        return db.execute(
            "SELECT COALESCE(SUM(keys),0), COALESCE(SUM(left_clicks),0), COALESCE(SUM(wheel_turns),0),"
            " COALESCE(SUM(move_px),0) FROM hourly"
        ).fetchone()


def shot(name):
    path = os.path.join(SHOTS, name + ".png")
    subprocess.run(["powershell", "-NoProfile", "-Command",
                    "Add-Type -AssemblyName System.Windows.Forms,System.Drawing;"
                    "$b=[System.Windows.Forms.SystemInformation]::VirtualScreen;"
                    "$i=New-Object System.Drawing.Bitmap $b.Width,$b.Height;"
                    "[System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size);"
                    f"$i.Save('{path}')"], check=False, timeout=30)


def typed(label):
    """Types with a held key, clicks, turns the wheel; returns what the database gained."""
    before = counts()
    for _ in range(10):
        key(0x41)
        key(0x41, up=True)
    for vk in (0xA0, 0x74, 0x61):  # left Shift, F5 and numpad 1, each held with auto-repeat
        for _ in range(6):
            key(vk)
        key(vk, up=True)
    for _ in range(3):
        mouse(0x0002)
        mouse(0x0004)
    for _ in range(12):
        mouse(0x0800, data=-120)
    for _ in range(96):  # 12 more notches in eighths, as a high-resolution wheel reports them
        mouse(0x0800, data=-15)
    for _ in range(20):
        mouse(0x0001, dx=10)
    time.sleep(8)  # the app saves every 5 s
    gained = [now - was for now, was in zip(counts(), before)]
    print(f"{label}: keys {gained[0]}, left clicks {gained[1]}, wheel turns {gained[2]:.3f}, moved {gained[3]:.0f} px;"
          f" foreground window: {title(user32.GetForegroundWindow())!r}")
    return gained


def key_names():
    with sqlite3.connect(DB) as db:
        return dict(db.execute("SELECT key, SUM(count) FROM key_daily GROUP BY key"))


def scan_codes():
    """Names come from the position on the keyboard; text sent by a program is not a key."""
    before, names = counts()[0], key_names()
    tap(0x5A, scan=0x15)  # the virtual key says Z, the position is US Y (a German keyboard)
    tap(0x25, scan=0x4B, flags=1)  # left arrow
    tap(0x64, scan=0x4B)  # numpad 4, same scan code without the extended flag
    for _ in range(2):
        key(0x15, scan=0xF2)  # 한/영 that never reports its release
    for char in "abc":
        tap(0, scan=ord(char), flags=4)  # KEYEVENTF_UNICODE
    time.sleep(8)
    gained = {k: v - names.get(k, 0) for k, v in key_names().items() if v != names.get(k, 0)}
    check(counts()[0] - before == 5, f"scan codes: 5 keys, program text not counted (got {counts()[0] - before})")
    # Letters are saved with the input language ("KeyY.en", "KeyY.ko"), which depends on the machine.
    gained = {k.split(".")[0]: v for k, v in gained.items()}
    check(gained == {"KeyY": 1, "ArrowLeft": 1}, f"scan codes: ranked as KeyY and ArrowLeft (got {gained})")


def clipboard():
    user32.GetClipboardData.restype = ctypes.c_void_p
    kernel32 = ctypes.windll.kernel32
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalLock.argtypes = kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
    if not user32.OpenClipboard(None):
        return None
    try:
        handle = user32.GetClipboardData(13)  # CF_UNICODETEXT
        if not handle:
            return None
        text = ctypes.wstring_at(kernel32.GlobalLock(handle))
        kernel32.GlobalUnlock(handle)
        return text
    finally:
        user32.CloseClipboard()


def chord(vk):
    key(0xA2)
    tap(vk)
    key(0xA2, up=True)


def dead_keys():
    """US-International: an accent key followed by a letter must give one accented letter."""
    subprocess.Popen(["notepad.exe"])
    time.sleep(3)
    notepad = user32.FindWindowW("Notepad", None)
    check(bool(notepad), "dead keys: Notepad opened")
    user32.LoadKeyboardLayoutW.restype = user32.GetKeyboardLayout.restype = ctypes.c_void_p
    layout = user32.LoadKeyboardLayoutW("00020409", 1)
    focus(notepad)
    user32.PostMessageW(notepad, 0x0050, 0, ctypes.c_void_p(layout))  # WM_INPUTLANGCHANGEREQUEST
    time.sleep(2)
    active = user32.GetKeyboardLayout(user32.GetWindowThreadProcessId(notepad, None))
    print(f"dead keys: layout wanted {layout:#x}, Notepad has {active:#x}")
    chord(0x41)
    tap(0x2E)
    for letter in (0x45, 0x41, 0x4F):  # e, a, o after the acute accent key
        tap(0xDE, scan=0x28)
        tap(letter)
        time.sleep(0.3)
    time.sleep(1)
    shot("3-dead-keys")
    chord(0x41)
    chord(0x43)
    time.sleep(1)
    text = clipboard()
    check(text == "\u00e9\u00e1\u00f3", f"dead keys: accented letters arrive while Keyduck runs (got {text!r})")
    user32.PostMessageW(notepad, 0x0050, 0, ctypes.c_void_p(user32.LoadKeyboardLayoutW("00000409", 1)))
    time.sleep(1)
    subprocess.run(["taskkill", "/F", "/IM", "notepad.exe"], capture_output=True)


def windows_of(pid):
    """Visible windows of the app wider than 100 px: {hwnd: (left, top, right, bottom)}."""
    found = {}

    def see(hwnd, _):
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        rect = wintypes.RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(rect))
        if owner.value == pid and user32.IsWindowVisible(hwnd) and rect.right - rect.left > 100:
            found[hwnd] = (rect.left, rect.top, rect.right, rect.bottom)
        return True

    user32.EnumWindows(ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)(see), 0)
    return found


def exstyle(hwnd):
    return user32.GetWindowLongW(hwnd, -20) & 0xFFFFFFFF  # GWL_EXSTYLE


def overlay_window(pid):
    """The character over the desktop: narrower than the dashboard, taller than the panel and toast."""
    for hwnd, (left, top, right, bottom) in windows_of(pid).items():
        if right - left < 500 and bottom - top > 200:
            return hwnd
    return None


def overlay(pid, front):
    """With the dashboard closed: it shows, stays off the taskbar and never takes the keyboard from `front`."""
    kept = lambda: user32.GetForegroundWindow() == front
    check(wait(lambda: overlay_window(pid), 20), "closing the dashboard brings the character over the desktop")
    hwnd = overlay_window(pid)
    if not hwnd:
        return
    time.sleep(5)  # its page draws the character
    style = exstyle(hwnd)
    through = lambda: bool(exstyle(hwnd) & 0x20)  # WS_EX_TRANSPARENT
    check(style & 0x80 and not style & 0x40000, f"it is on neither the taskbar nor Alt+Tab (style {style:#x})")
    check(style & 0x8 and style & 0x08000000, f"it is on top and not for activating (style {style:#x})")
    check(through(), "clicks pass through while the pointer is elsewhere")
    check(kept(), f"showing it leaves the keyboard alone (foreground {title(user32.GetForegroundWindow())!r})")
    left, top, right, bottom = windows_of(pid)[hwnd]
    x, y = (left + right) // 2, (top + bottom) // 2
    user32.SetCursorPos(x, y)
    check(wait(lambda: not through(), 20), "the pointer on the character makes it catch clicks")
    time.sleep(1)
    check(kept(), f"pointing at it leaves the keyboard alone (foreground {title(user32.GetForegroundWindow())!r})")
    click_at(x, y)
    time.sleep(1)
    check(kept(), f"a click on it too (foreground {title(user32.GetForegroundWindow())!r})")
    check(user32.IsWindowVisible(hwnd), "it is still there")
    shot("3-overlay")
    user32.SetCursorPos(max(left - 100, 0), max(top - 100, 0))
    check(wait(through, 10), "and lets clicks through again once the pointer leaves")
    check(kept(), "with the keyboard still where it was")


def click_at(x, y, right=False):
    user32.SetCursorPos(int(x), int(y))
    time.sleep(0.5)
    mouse(0x0008 if right else 0x0002)
    mouse(0x0010 if right else 0x0004)


def in_window(hwnd):
    """Top-left corner and size of the page inside the window, in screen pixels (the runner is at 100%)."""
    corner, size = wintypes.POINT(), wintypes.RECT()
    user32.ClientToScreen(wintypes.HWND(hwnd), ctypes.byref(corner))
    user32.GetClientRect(wintypes.HWND(hwnd), ctypes.byref(size))
    return corner.x, corner.y, size.right, size.bottom


def grab():
    """The primary screen as (width, height, BGRA bytes), taken in milliseconds (`shot` takes seconds)."""
    gdi32 = ctypes.windll.gdi32
    user32.GetDC.restype = gdi32.CreateCompatibleDC.restype = ctypes.c_void_p
    gdi32.CreateCompatibleBitmap.restype = gdi32.SelectObject.restype = ctypes.c_void_p
    gdi32.CreateCompatibleDC.argtypes = gdi32.DeleteDC.argtypes = gdi32.DeleteObject.argtypes = [ctypes.c_void_p]
    gdi32.CreateCompatibleBitmap.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int]
    gdi32.SelectObject.argtypes = [ctypes.c_void_p] * 2
    gdi32.BitBlt.argtypes = [ctypes.c_void_p] + [ctypes.c_int] * 4 + [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, wintypes.DWORD]
    gdi32.GetDIBits.argtypes = [ctypes.c_void_p] * 2 + [wintypes.UINT] * 2 + [ctypes.c_void_p] * 2 + [wintypes.UINT]
    user32.ReleaseDC.argtypes = [ctypes.c_void_p] * 2
    width, height = user32.GetSystemMetrics(0), user32.GetSystemMetrics(1)
    screen = user32.GetDC(None)
    memory = gdi32.CreateCompatibleDC(screen)
    bitmap = gdi32.CreateCompatibleBitmap(screen, width, height)
    old = gdi32.SelectObject(memory, bitmap)
    gdi32.BitBlt(memory, 0, 0, width, height, screen, 0, 0, 0x40CC0020)  # SRCCOPY | CAPTUREBLT
    gdi32.SelectObject(memory, old)
    header = ctypes.create_string_buffer(struct.pack("<IiiHHIIiiII", 40, width, -height, 1, 32, 0, 0, 0, 0, 0, 0))
    pixels = ctypes.create_string_buffer(width * height * 4)
    gdi32.GetDIBits(memory, bitmap, 0, height, pixels, header, 0)
    gdi32.DeleteObject(bitmap)
    gdi32.DeleteDC(memory)
    user32.ReleaseDC(None, screen)
    return width, height, pixels.raw


def save(name, picture):
    width, height, bgra = picture
    rgb = bytearray(width * height * 3)
    rgb[0::3], rgb[1::3], rgb[2::3] = bgra[2::4], bgra[1::4], bgra[0::4]
    rows = b"".join(b"\0" + bytes(rgb[y * width * 3:(y + 1) * width * 3]) for y in range(height))
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    with open(os.path.join(SHOTS, name + ".png"), "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def card_pixels(picture, before, left, top):
    """Where the toast's character is (left end of the card): the share of yellow pixels, and of changed ones.
    The white card cannot be told from the white page behind it, the yellow duck can."""
    width, _, bgra = picture
    at = [(y * width + x) * 4 for y in range(top + 20, top + 76, 2) for x in range(left + 20, left + 80, 2)]
    yellow = sum(bgra[i + 2] > 200 and bgra[i + 1] > 150 and bgra[i] < 120 for i in at)
    changed = sum(bgra[i:i + 3] != before[2][i:i + 3] for i in at)
    return yellow / len(at), changed / len(at)


def toast(window, label):
    """Clicks the test button and watches the screen: the card itself must appear, not only its window."""
    x, y, width, height = in_window(window)
    before_windows, before = set(windows_of(app.pid)), grab()
    click_at(x + width - 124, y + height - 186)  # "Send test notification", above the clear-records and update rows (English, 880 px wide)
    if not wait(lambda: set(windows_of(app.pid)) - before_windows, 5):
        check(False, f"toast, {label}: its window appears")
        return
    appeared = time.time()
    left, top, right, bottom = windows_of(app.pid)[(set(windows_of(app.pid)) - before_windows).pop()]
    samples = []
    for at in (0.1, 0.3, 0.6, 1.0, 1.5, 2.0, 3.0, 4.5):
        time.sleep(max(0, appeared + at - time.time()))
        taken = time.time() - appeared
        picture = grab()
        samples.append((round(taken, 2), *(round(v, 2) for v in card_pixels(picture, before, left, top))))
        if at in (0.3, 2.0, 4.5):
            save(f"6-toast-{label}-{at}s", picture)
    print(f"toast, {label}: window {left},{top},{right},{bottom}; (seconds, yellow, changed): {samples}")
    shown = [t for t, yellow, changed in samples if yellow > 0.1 and changed > 0.2]
    check(bool(shown), f"toast, {label}: the card is painted (seen at {shown} s)")
    wait(lambda: not set(windows_of(app.pid)) - before_windows, 8)


def settings_and_toast(window):
    focus(window)
    x, y, width, height = in_window(window)
    click_at(x + width - 43, y + 37)  # the gear, at the top right of the dashboard
    # The panel opens by widening the window: no wider window, no panel, and no button to press.
    check(wait(lambda: in_window(window)[2] > width + 100, 10), "the gear opens the settings panel")
    time.sleep(2)
    x, y, width, height = in_window(window)
    click_at(x + width - 83, y + 89)  # the "General" tab, where the test notification is
    time.sleep(1)
    shot("5-settings")
    # The rows are taller than the window: the test button is clicked with the page scrolled to its end.
    user32.SetCursorPos(x + width - 200, y + height // 2)
    for _ in range(20):
        mouse(0x0800, data=-120)
    time.sleep(2)
    shot("5-settings-end")
    # Windows with "animation effects" off asks pages for reduced motion: the card must show either way.
    animations = wintypes.BOOL()
    user32.SystemParametersInfoW(0x1042, 0, ctypes.byref(animations), 0)
    for enabled in (animations.value, 1 - animations.value):
        user32.SystemParametersInfoW(0x1043, 0, ctypes.c_void_p(enabled), 2)
        time.sleep(2)
        toast(window, "animations-on" if enabled else "animations-off")
    user32.SystemParametersInfoW(0x1043, 0, ctypes.c_void_p(animations.value), 2)


def tray_rect():
    """Puts the icon on the taskbar itself instead of the hidden icons, and returns where it is."""
    root = r"Control Panel\NotifyIconSettings"
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, root) as base:
            for i in range(winreg.QueryInfoKey(base)[0]):
                with winreg.OpenKey(base, winreg.EnumKey(base, i), 0, winreg.KEY_READ | winreg.KEY_WRITE) as entry:
                    try:
                        if winreg.QueryValueEx(entry, "ExecutablePath")[0].endswith("desktrace.exe"):
                            winreg.SetValueEx(entry, "IsPromoted", 0, winreg.REG_DWORD, 1)
                    except OSError:
                        pass
    except OSError as error:
        print("tray: no NotifyIconSettings:", error)
    time.sleep(3)

    class Identifier(ctypes.Structure):
        _fields_ = [("size", wintypes.DWORD), ("hwnd", wintypes.HWND), ("id", wintypes.UINT), ("guid", ctypes.c_byte * 16)]

    user32.FindWindowExW.restype = wintypes.HWND
    hwnd = None
    while True:
        hwnd = user32.FindWindowExW(None, hwnd, "tray_icon_app", None)
        if not hwnd:
            return None
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value != app.pid:
            continue
        for uid in range(50):
            ident = Identifier(ctypes.sizeof(Identifier), hwnd, uid)
            rect = wintypes.RECT()
            if ctypes.windll.shell32.Shell_NotifyIconGetRect(ctypes.byref(ident), ctypes.byref(rect)) == 0:
                return rect


def tray():
    rect = tray_rect()
    check(rect is not None, "the tray icon exists")
    if rect is None:
        return
    x, y = (rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2
    print(f"tray icon at {rect.left},{rect.top},{rect.right},{rect.bottom}")
    user32.SetCursorPos(int(x), int(y))
    time.sleep(1)
    shot("7-tray")

    before = set(windows_of(app.pid))
    opened = closed = 0
    new = lambda: set(windows_of(app.pid)) - before
    for attempt in range(1, 11):
        click_at(x, y)
        if not wait(new, 3):
            print(f"panel: attempt {attempt} did not open; foreground {title(user32.GetForegroundWindow())!r}")
            continue
        opened += 1
        if attempt == 1:
            time.sleep(2)
            shot("8-panel")
            left, top, right, bottom = windows_of(app.pid)[new().pop()]
            check((right - left, bottom - top) == (340, 96), f"the panel window has no frame (is {right - left}x{bottom - top})")
        tap(0x1B)
        wait(lambda: not new(), 3)
        closed += not new()
        time.sleep(1)
    check(opened == 10, f"left click on the tray icon opens the panel ({opened} of 10)")
    check(closed == opened, f"Esc closes it ({closed} of {opened})")

    time.sleep(7)
    click_at(x, y, right=True)
    menu = lambda: user32.IsWindowVisible(user32.FindWindowW("#32768", None))
    check(wait(menu, 10), "right click on the tray icon opens the menu")
    time.sleep(1)
    shot("9-menu")
    saved = counts()[0]
    # Typed and quit within about a second: only saving on Quit can keep all of them.
    for _ in range(20):
        tap(0x5A)
    menu_rect = wintypes.RECT()
    user32.GetWindowRect(user32.FindWindowW("#32768", None), ctypes.byref(menu_rect))
    print(f"menu at {menu_rect.left},{menu_rect.top},{menu_rect.right},{menu_rect.bottom}")
    click_at((menu_rect.left + menu_rect.right) / 2, menu_rect.bottom - 16)  # Quit, the last item
    ended = wait(lambda: app.poll() is not None, 10)
    if not ended:
        shot("10-after-quit")
    check(ended, "Quit in the menu ends the app")
    time.sleep(1)
    check(counts()[0] - saved >= 20, f"Quit saves what was just typed (got {counts()[0] - saved} of 20 or more)")


def fits(window):
    frame, work = wintypes.RECT(), wintypes.RECT()
    ctypes.windll.dwmapi.DwmGetWindowAttribute(wintypes.HWND(window), 9, ctypes.byref(frame), ctypes.sizeof(frame))
    user32.SystemParametersInfoW(0x30, 0, ctypes.byref(work), 0)  # SPI_GETWORKAREA
    check(frame.left >= work.left and frame.top >= work.top and frame.right <= work.right and frame.bottom <= work.bottom,
          f"the window is inside the work area (window {frame.left},{frame.top},{frame.right},{frame.bottom};"
          f" work {work.left},{work.top},{work.right},{work.bottom})")


app = subprocess.Popen([EXE])
try:
    # The app opens it after its first web view is made, which took over 20 s on a slow runner.
    started = time.time()
    check(wait(lambda: os.path.exists(DB), 60), "the database file appears")
    print(f"database: waited {time.time() - started:.1f} s")
    check(wait(lambda: main_window(app.pid), 20), "the dashboard window appears")
    if not main_window(app.pid):
        sys.exit("no dashboard window")
    time.sleep(5)
    check(app.poll() is None, "the process stays alive")
    shot("1-start")
    window = main_window(app.pid)
    fits(window)

    other = subprocess.Popen(["notepad.exe"])
    time.sleep(3)
    notepad = user32.FindWindowW("Notepad", None)
    if notepad:
        user32.ShowWindow(notepad, 3)  # maximised, so the clicks land in it
        focus(notepad)
    # The Alt taps above are keys too, so counts are taken only inside `typed`.
    time.sleep(7)
    for label in ["another app in front", "Keyduck in front"]:
        if label == "Keyduck in front":
            subprocess.run(["taskkill", "/F", "/IM", "notepad.exe"], capture_output=True)
            focus(window)
            time.sleep(7)
        keys, clicks, turns, moved = typed(label)
        check(keys == 13, f"{label}: 10 letters and 3 held keys count 13 (got {keys})")
        check(clicks == 3, f"{label}: 3 clicks (got {clicks})")
        check(abs(turns - 1) < 0.01, f"{label}: 24 notches are 1 turn (got {turns:.3f})")
        check(moved > 0, f"{label}: mouse movement is counted")
    shot("2-after-typing")
    scan_codes()
    dead_keys()

    # The character over the desktop stays while the dashboard is open, and its button switches it off and on.
    check(wait(lambda: overlay_window(app.pid), 10), "the character is over the desktop while the dashboard is open")
    dx, dy, dw, _ = in_window(window)
    click_at(dx + dw - 172, dy + 37)  # "On-screen character" button
    check(wait(lambda: not overlay_window(app.pid), 10), "the button takes the character off the desktop")
    shot("2b-character-off")
    click_at(dx + dw - 172, dy + 37)
    check(wait(lambda: overlay_window(app.pid), 10), "and brings it back")
    shot("2c-character-back")
    other = subprocess.Popen(["notepad.exe"])
    time.sleep(3)
    notepad = user32.FindWindowW("Notepad", None)
    if notepad:
        focus(notepad)
    front = user32.GetForegroundWindow()
    user32.PostMessageW(window, 0x0010, 0, 0)  # WM_CLOSE: the window only hides
    check(wait(lambda: not main_window(app.pid), 10) and app.poll() is None, "closing hides the window and keeps running")
    overlay(app.pid, front)
    subprocess.run(["taskkill", "/F", "/IM", "notepad.exe"], capture_output=True)
    second = subprocess.Popen([EXE])
    check(wait(lambda: second.poll() is not None, 10), "a second start exits")
    check(wait(lambda: main_window(app.pid), 10), "and shows the window of the first")
    check(app.poll() is None, "which is still running")
    time.sleep(3)
    shot("4-second-start")
    settings_and_toast(main_window(app.pid))
    tray()
finally:
    subprocess.run(["taskkill", "/F", "/T", "/PID", str(app.pid)], capture_output=True)

sys.exit("\n".join(["failed:"] + problems) if problems else 0)
