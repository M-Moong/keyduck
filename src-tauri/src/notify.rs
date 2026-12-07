//! Desktop notifications.
//!
//! macOS: UserNotifications (UNUserNotificationCenter). The old NSUserNotificationCenter path that
//! tauri-plugin-notification uses never asks for authorization, so a denied or undetermined app
//! gets nothing shown and no error. Windows keeps the plugin.

use std::sync::mpsc::Receiver;
use std::time::Duration;

use tauri::AppHandle;

const WAIT: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Granted,
    Denied,
    NotDetermined,
    /// macOS refused to even ask (ad-hoc signed or unregistered app). Remembered for this session only.
    Unsupported,
}

impl Status {
    pub fn as_str(self) -> &'static str {
        match self {
            Status::Granted => "granted",
            Status::Denied => "denied",
            Status::NotDetermined => "not_determined",
            Status::Unsupported => "unsupported",
        }
    }
}

/// Which banner the user saw.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Channel {
    System,
    Toast,
}

impl Channel {
    pub fn as_str(self) -> &'static str {
        match self {
            Channel::System => "system",
            Channel::Toast => "toast",
        }
    }
}

/// One banner per event: the system notification when it is granted and delivers, else the in-app toast.
pub fn deliver_with(
    status: Status,
    system: impl FnOnce() -> Result<(), String>,
    toast: impl FnOnce() -> Result<(), String>,
) -> Result<Channel, String> {
    if status == Status::Granted {
        match system() {
            Ok(()) => return Ok(Channel::System),
            Err(e) => eprintln!("system notification failed, showing the toast instead: {e}"),
        }
    }
    toast()?;
    Ok(Channel::Toast)
}

#[cfg(target_os = "macos")]
mod imp {
    use std::ptr::NonNull;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc::{self, Receiver};
    use std::time::{SystemTime, UNIX_EPOCH};

    use block2::RcBlock;
    use tauri::AppHandle;
    use objc2::rc::Retained;
    use objc2::runtime::{Bool, NSObject, NSObjectProtocol, ProtocolObject};
    use objc2::{define_class, msg_send, AllocAnyThread};
    use objc2_foundation::{NSBundle, NSError, NSString};
    use objc2_user_notifications::{
        UNAuthorizationOptions, UNAuthorizationStatus, UNMutableNotificationContent, UNNotification,
        UNNotificationPresentationOptions, UNNotificationRequest, UNNotificationSettings, UNNotificationSound,
        UNUserNotificationCenter, UNUserNotificationCenterDelegate,
    };

    use super::{Status, WAIT};

    define_class!(
        #[unsafe(super(NSObject))]
        #[name = "DesktraceNotificationDelegate"]
        struct Delegate;

        unsafe impl NSObjectProtocol for Delegate {}

        unsafe impl UNUserNotificationCenterDelegate for Delegate {
            // Without this, macOS hides banners while Desktrace is frontmost.
            #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
            fn will_present(
                &self,
                _center: &UNUserNotificationCenter,
                _notification: &UNNotification,
                handler: &block2::DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
            ) {
                handler.call((UNNotificationPresentationOptions::Banner
                    | UNNotificationPresentationOptions::List
                    | UNNotificationPresentationOptions::Sound,));
            }
        }
    );

    /// Set when macOS answered the authorization request with an error. Not persisted.
    static REFUSED: AtomicBool = AtomicBool::new(false);

    /// UNUserNotificationCenter needs a bundle identifier; unbundled runs (cargo run) crash without one.
    fn bundled() -> Result<(), String> {
        match NSBundle::mainBundle().bundleIdentifier() {
            Some(_) => Ok(()),
            None => Err("no bundle identifier: notifications need the .app bundle".into()),
        }
    }

    fn map(status: UNAuthorizationStatus) -> Status {
        match status {
            UNAuthorizationStatus::NotDetermined => Status::NotDetermined,
            UNAuthorizationStatus::Denied => Status::Denied,
            _ => Status::Granted,
        }
    }

    /// Installs the delegate that shows banners in the foreground. Call once at setup.
    pub fn install() -> Result<(), String> {
        bundled()?;
        let delegate: Retained<Delegate> = unsafe { msg_send![Delegate::alloc(), init] };
        let center = UNUserNotificationCenter::currentNotificationCenter();
        center.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        // UNUserNotificationCenter holds its delegate weakly; the delegate lives as long as the app.
        std::mem::forget(delegate);
        Ok(())
    }

    pub fn status() -> Result<Status, String> {
        if bundled().is_err() || REFUSED.load(Ordering::SeqCst) {
            return Ok(Status::Unsupported);
        }
        let (tx, rx) = mpsc::channel();
        let block = RcBlock::new(move |settings: NonNull<UNNotificationSettings>| {
            let status = unsafe { settings.as_ref().authorizationStatus() };
            let _ = tx.send(status);
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .getNotificationSettingsWithCompletionHandler(&block);
        let status = rx.recv_timeout(WAIT).map_err(|e| e.to_string())?;
        Ok(map(status))
    }

    /// Shows the system prompt if the user has not answered yet. The receiver gets the answer.
    /// Blocks until the user answers, so call it off the main thread.
    pub fn request() -> Receiver<Result<Status, String>> {
        let (tx, rx) = mpsc::channel();
        if bundled().is_err() {
            let _ = tx.send(Ok(Status::Unsupported));
            return rx;
        }
        let answer = tx.clone();
        let block = RcBlock::new(move |granted: Bool, error: *mut NSError| {
            let result = if error.is_null() {
                Ok(if granted.as_bool() { Status::Granted } else { Status::Denied })
            } else {
                // macOS refused to ask: "Notifications are not allowed for this application".
                let text = unsafe { (*error).localizedDescription() }.to_string();
                eprintln!("notification authorization refused by macOS: {text}");
                REFUSED.store(true, Ordering::SeqCst);
                Ok(Status::Unsupported)
            };
            let _ = answer.send(result);
        });
        UNUserNotificationCenter::currentNotificationCenter().requestAuthorizationWithOptions_completionHandler(
            UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
            &block,
        );
        rx
    }

    pub fn send(_app: &AppHandle, title: &str, body: &str) -> Result<(), String> {
        // Adding a request without authorization is accepted and then silently dropped, so check first.
        match status()? {
            Status::Granted => {}
            Status::Denied => return Err("notifications are off for Desktrace in System Settings".into()),
            Status::NotDetermined => return Err("notification permission has not been granted yet".into()),
            Status::Unsupported => return Err("macOS does not allow notifications for this build".into()),
        }
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(title));
        content.setBody(&NSString::from_str(body));
        content.setSound(Some(&UNNotificationSound::defaultSound()));
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e| e.to_string())?.as_nanos();
        let id = NSString::from_str(&format!("desktrace-{nanos}"));
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(&id, &content, None);

        let (tx, rx) = mpsc::channel();
        let block = RcBlock::new(move |error: *mut NSError| {
            let result = if error.is_null() {
                Ok(())
            } else {
                Err(unsafe { (*error).localizedDescription() }.to_string())
            };
            let _ = tx.send(result);
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .addNotificationRequest_withCompletionHandler(&request, Some(&block));
        rx.recv_timeout(WAIT).map_err(|e| e.to_string())?
    }

    pub fn open_settings() -> Result<(), String> {
        std::process::Command::new("open")
            .arg("x-apple.systempreferences:com.apple.Notifications-Settings.extension")
            .status()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use std::sync::mpsc::{self, Receiver};

    use tauri::AppHandle;
    use tauri_plugin_notification::NotificationExt;

    use super::Status;

    pub fn install() -> Result<(), String> {
        Ok(())
    }

    pub fn status() -> Result<Status, String> {
        Ok(Status::Granted)
    }

    pub fn request() -> Receiver<Result<Status, String>> {
        let (tx, rx) = mpsc::channel();
        let _ = tx.send(Ok(Status::Granted));
        rx
    }

    pub fn send(app: &AppHandle, title: &str, body: &str) -> Result<(), String> {
        app.notification()
            .builder()
            .title(title)
            .body(body)
            .show()
            .map_err(|e| e.to_string())
    }

    pub fn open_settings() -> Result<(), String> {
        std::process::Command::new("cmd")
            .args(["/C", "start", "ms-settings:notifications"])
            .status()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}

pub fn install() -> Result<(), String> {
    imp::install()
}

pub fn status() -> Result<Status, String> {
    imp::status()
}

/// `status()` as the UI sees it: an error reads as unsupported, so a failed check never blocks counting.
pub fn status_or_unsupported() -> Status {
    imp::status().unwrap_or(Status::Unsupported)
}

/// Starts the system prompt. The receiver yields the status after the user answers.
pub fn request() -> Receiver<Result<Status, String>> {
    imp::request()
}

/// Delivers one banner. Errors are returned and logged by the caller, never dropped.
pub fn send(app: &AppHandle, title: &str, body: &str) -> Result<(), String> {
    imp::send(app, title, body)
}

pub fn open_settings() -> Result<(), String> {
    imp::open_settings()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn granted_and_delivered_uses_the_system_banner_only() {
        let r = deliver_with(Status::Granted, || Ok(()), || panic!("toast must not show"));
        assert_eq!(r, Ok(Channel::System));
    }

    #[test]
    fn granted_but_failed_send_falls_back_to_the_toast() {
        let mut toast = 0;
        let r = deliver_with(Status::Granted, || Err("delivery failed".into()), || {
            toast += 1;
            Ok(())
        });
        assert_eq!(r, Ok(Channel::Toast));
        assert_eq!(toast, 1);
    }

    #[test]
    fn denied_unsupported_and_undecided_never_try_the_system_banner() {
        for status in [Status::Denied, Status::NotDetermined, Status::Unsupported] {
            let r = deliver_with(status, || panic!("system must not be tried"), || Ok(()));
            assert_eq!(r, Ok(Channel::Toast), "{status:?}");
        }
    }

    #[test]
    fn a_failing_toast_is_returned_to_the_caller() {
        let r = deliver_with(Status::Unsupported, || Ok(()), || Err("toast window is missing".into()));
        assert_eq!(r, Err("toast window is missing".to_string()));
    }

    #[test]
    fn status_strings_match_the_ui_contract() {
        assert_eq!(Status::Granted.as_str(), "granted");
        assert_eq!(Status::Denied.as_str(), "denied");
        assert_eq!(Status::NotDetermined.as_str(), "not_determined");
        assert_eq!(Status::Unsupported.as_str(), "unsupported");
        assert_eq!(Channel::System.as_str(), "system");
        assert_eq!(Channel::Toast.as_str(), "toast");
    }
}
