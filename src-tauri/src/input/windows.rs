//! Windows backend: our own low-level keyboard and mouse hooks on one thread with a message loop.
//! The thread lives as long as the process; events go to the sink only while started.
//! The callbacks only add to counters, always pass the event on, and never ask Windows for text.

use std::cell::RefCell;
use std::ptr::null_mut;
use std::sync::{mpsc, Arc, Mutex};

use windows_sys::Win32::Foundation::{GetLastError, LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetMessageW, SetWindowsHookExW, HC_ACTION, KBDLLHOOKSTRUCT, LLKHF_EXTENDED, LLKHF_UP,
    MSG, MSLLHOOKSTRUCT, WH_KEYBOARD_LL, WH_MOUSE_LL,
};

use super::win_hook::Hook;
use crate::stats::{InputEvent, Pending};

type Sink = Arc<Pending>;

static ACTIVE_SINK: Mutex<Option<Sink>> = Mutex::new(None);
static INSTALLED: Mutex<bool> = Mutex::new(false);

thread_local! {
    /// Used by the callbacks only, which run on the thread that installed them.
    static HOOK: RefCell<Hook> = RefCell::default();
}

pub fn permission_granted() -> bool {
    true // low-level hooks need no OS permission
}

pub fn request_permission() {}

pub struct Listener;

/// Runs on every event, also while paused, so a key released then is not left "held".
fn deliver(translate: impl FnOnce(&mut Hook) -> Option<InputEvent>) {
    HOOK.with_borrow_mut(|hook| {
        let event = translate(hook);
        match ACTIVE_SINK.lock().unwrap().as_ref() {
            Some(sink) => {
                if let Some(event) = event {
                    sink.apply(event);
                }
            }
            None => hook.last = None, // do not count the jump from movement while stopped
        }
    });
}

unsafe extern "system" fn keyboard(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let k = unsafe { &*(lparam as *const KBDLLHOOKSTRUCT) };
        deliver(|hook| hook.key(k.scanCode, k.vkCode, k.flags & LLKHF_EXTENDED != 0, k.flags & LLKHF_UP == 0));
    }
    unsafe { CallNextHookEx(null_mut(), code, wparam, lparam) }
}

unsafe extern "system" fn mouse(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let m = unsafe { &*(lparam as *const MSLLHOOKSTRUCT) };
        deliver(|hook| hook.mouse(wparam as u32, m.pt.x, m.pt.y, m.mouseData));
    }
    unsafe { CallNextHookEx(null_mut(), code, wparam, lparam) }
}

/// Installs both hooks on a new thread that then waits for their events for good.
fn install() -> Result<(), String> {
    let (ready_tx, ready_rx) = mpsc::channel::<Result<(), String>>();
    std::thread::spawn(move || unsafe {
        let failed = || format!("input hook could not be installed (error {})", GetLastError());
        if SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard), null_mut(), 0).is_null()
            || SetWindowsHookExW(WH_MOUSE_LL, Some(mouse), null_mut(), 0).is_null()
        {
            // Ending the thread removes a hook that was installed.
            let _ = ready_tx.send(Err(failed()));
            return;
        }
        let _ = ready_tx.send(Ok(()));
        let mut message: MSG = std::mem::zeroed();
        while GetMessageW(&mut message, null_mut(), 0, 0) > 0 {}
    });
    ready_rx.recv().map_err(|_| "input hook thread exited before starting".to_string())?
}

pub fn start(sink: Sink) -> Result<Listener, String> {
    let mut installed = INSTALLED.lock().unwrap();
    if !*installed {
        install()?;
        *installed = true;
    }
    *ACTIVE_SINK.lock().unwrap() = Some(sink);
    Ok(Listener)
}

impl Listener {
    pub fn stop(self) {
        *ACTIVE_SINK.lock().unwrap() = None;
    }
}
