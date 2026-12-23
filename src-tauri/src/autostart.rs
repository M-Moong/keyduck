//! "Open at login". The system's own registration is the only record; nothing is saved by the app.

#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(target_os = "windows", allow(dead_code))] // the last two are macOS answers
pub enum State {
    On,
    Off,
    /// macOS: registered, but switched off in System Settings.
    Approval,
    /// macOS before 13, which has no SMAppService.
    Unsupported,
}

/// `SMAppService.Status`: 1 is enabled, 2 requires approval, 0 and 3 are not registered and not found.
#[cfg(any(test, target_os = "macos"))]
fn from_status(status: isize) -> State {
    match status {
        1 => State::On,
        2 => State::Approval,
        _ => State::Off,
    }
}

/// Task Manager and Windows Settings leave the Run entry and mark it in StartupApproved: an odd first byte is off.
#[cfg(any(test, target_os = "windows"))]
fn from_run(registered: bool, approved: Option<&[u8]>) -> State {
    let disabled = approved.and_then(|b| b.first()).is_some_and(|b| b & 1 == 1);
    if registered && !disabled {
        State::On
    } else {
        State::Off
    }
}

#[cfg(target_os = "macos")]
mod os {
    use super::State;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject};
    use objc2::{msg_send, ClassType};
    use objc2_foundation::NSError;

    #[link(name = "ServiceManagement", kind = "framework")]
    extern "C" {}

    fn class() -> Option<&'static AnyClass> {
        let _ = NSError::class(); // Foundation is loaded
        AnyClass::get(c"SMAppService")
    }

    fn service() -> Option<Retained<AnyObject>> {
        let class = class()?;
        unsafe { msg_send![class, mainAppService] }
    }

    pub fn read() -> State {
        let Some(service) = service() else {
            return State::Unsupported;
        };
        super::from_status(unsafe { msg_send![&service, status] })
    }

    pub fn set(on: bool) -> Result<(), String> {
        let service = service().ok_or("needs macOS 13")?;
        let done: Result<(), Retained<NSError>> = unsafe {
            if on {
                msg_send![&service, registerAndReturnError: _]
            } else {
                msg_send![&service, unregisterAndReturnError: _]
            }
        };
        done.map_err(|e| e.localizedDescription().to_string())
    }

    pub fn open_settings() {
        if let Some(class) = class() {
            let _: () = unsafe { msg_send![class, openSystemSettingsLoginItems] };
        }
    }
}

#[cfg(target_os = "windows")]
mod os {
    use super::State;
    use windows_sys::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
    use windows_sys::Win32::System::Registry::{
        RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_ANY,
    };

    const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
    /// The product name: the NSIS uninstaller removes the Run value of this name, except during an update.
    const NAME: &str = "Keyduck";

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    /// The first bytes of the value, or None when it does not exist.
    fn value(key: &str) -> Option<Vec<u8>> {
        let mut data = vec![0u8; 2048];
        let mut len = data.len() as u32;
        let code = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                wide(key).as_ptr(),
                wide(NAME).as_ptr(),
                RRF_RT_ANY,
                std::ptr::null_mut(),
                data.as_mut_ptr().cast(),
                &mut len,
            )
        };
        (code == ERROR_SUCCESS).then(|| {
            data.truncate(len as usize);
            data
        })
    }

    fn delete(key: &str) -> Result<(), String> {
        match unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, wide(key).as_ptr(), wide(NAME).as_ptr()) } {
            ERROR_SUCCESS | ERROR_FILE_NOT_FOUND => Ok(()),
            code => Err(format!("registry error {code}")),
        }
    }

    pub fn read() -> State {
        super::from_run(value(RUN).is_some(), value(APPROVED).as_deref())
    }

    /// Only ever called by the switch, so clearing a mark left by Task Manager is what the user asked for.
    pub fn set(on: bool) -> Result<(), String> {
        if !on {
            delete(RUN)?;
            return delete(APPROVED);
        }
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let command = wide(&format!("\"{}\"", exe.display()));
        let code = unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                wide(RUN).as_ptr(),
                wide(NAME).as_ptr(),
                REG_SZ,
                command.as_ptr().cast(),
                (command.len() * 2) as u32,
            )
        };
        if code != ERROR_SUCCESS {
            return Err(format!("registry error {code}"));
        }
        delete(APPROVED)
    }

    pub fn open_settings() {}
}

// Async: these talk to a system service.
#[tauri::command]
pub async fn get_autostart() -> State {
    os::read()
}

#[tauri::command]
pub async fn set_autostart(on: bool) -> Result<(), String> {
    os::set(on)
}

#[tauri::command]
pub fn open_login_items() {
    os::open_settings()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn macos_status_is_read_as_the_switch_shows_it() {
        assert_eq!(
            [0, 1, 2, 3].map(from_status),
            [State::Off, State::On, State::Approval, State::Off]
        );
    }

    #[test]
    fn windows_entry_switched_off_outside_the_app_stays_off() {
        assert_eq!(from_run(false, None), State::Off);
        assert_eq!(from_run(false, Some(&[2, 0])), State::Off);
        assert_eq!(from_run(true, None), State::On);
        assert_eq!(from_run(true, Some(&[2, 0])), State::On);
        assert_eq!(from_run(true, Some(&[6, 0])), State::On);
        assert_eq!(from_run(true, Some(&[3, 0])), State::Off);
        assert_eq!(from_run(true, Some(&[7, 0])), State::Off);
    }

    /// Registers and removes a real login item, so only by hand, from a throwaway app bundle.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore]
    fn real_login_item_round_trip() {
        println!("before: {:?}", os::read());
        println!("register: {:?}", os::set(true));
        println!("after register: {:?}", os::read());
        println!("unregister: {:?}", os::set(false));
        println!("after unregister: {:?}", os::read());
    }
}
