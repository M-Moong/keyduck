"""Smoke check of the installed app on a Windows runner: python smoke-windows.py <desktrace.exe>.

Starts the app, sends real (injected) input, reads the counts from its database, starts it a second
time and takes pictures of the desktop. Exits non-zero when something is wrong.
"""
import ctypes, os, sqlite3, subprocess, sys, time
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


def key(vk, up=False):
    user32.keybd_event(vk, user32.MapVirtualKeyW(vk, 0), 2 if up else 0, 0)
    time.sleep(0.03)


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
                    f"$i.Save('{path}')"], check=False)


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
    for _ in range(24):
        mouse(0x0800, data=-120)
    for _ in range(20):
        mouse(0x0001, dx=10)
    time.sleep(8)  # the app saves every 5 s
    gained = [now - was for now, was in zip(counts(), before)]
    print(f"{label}: keys {gained[0]}, left clicks {gained[1]}, wheel turns {gained[2]:.3f}, moved {gained[3]:.0f} px;"
          f" foreground window: {title(user32.GetForegroundWindow())!r}")
    return gained


app = subprocess.Popen([EXE])
try:
    check(wait(lambda: os.path.exists(DB), 60), "the database file appears")
    check(wait(lambda: main_window(app.pid), 60), "the dashboard window appears")
    time.sleep(15)
    check(app.poll() is None, "the process stays alive")
    shot("1-start")
    window = main_window(app.pid)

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

    user32.PostMessageW(window, 0x0010, 0, 0)  # WM_CLOSE: the window only hides
    check(wait(lambda: not main_window(app.pid), 10) and app.poll() is None, "closing hides the window and keeps running")
    second = subprocess.Popen([EXE])
    check(wait(lambda: second.poll() is not None, 30), "a second start exits")
    check(wait(lambda: main_window(app.pid), 10), "and shows the window of the first")
    check(app.poll() is None, "which is still running")
    time.sleep(3)
    shot("3-second-start")
finally:
    subprocess.run(["taskkill", "/F", "/T", "/PID", str(app.pid)], capture_output=True)

sys.exit("\n".join(["failed:"] + problems) if problems else 0)
