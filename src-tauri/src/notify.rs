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
}

impl Status {
    pub fn as_str(self) -> &'static str {
        match self {
            Status::Granted => "granted",
            Status::Denied => "denied",
            Status::NotDetermined => "not_determined",
        }
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use std::ptr::NonNull;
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
        bundled()?;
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
        if let Err(e) = bundled() {
            let _ = tx.send(Err(e));
            return rx;
        }
        let answer = tx.clone();
        let block = RcBlock::new(move |granted: Bool, error: *mut NSError| {
            let result = if error.is_null() {
                Ok(if granted.as_bool() { Status::Granted } else { Status::Denied })
            } else {
                let text = unsafe { (*error).localizedDescription() }.to_string();
                Err(text)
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
