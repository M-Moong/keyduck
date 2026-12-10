//! Update check at launch: a newer GitHub release shows the toast with an install button.

use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::toast;

/// The update the toast offers, kept until the install button is pressed.
#[derive(Default)]
pub struct Pending(Mutex<Option<Update>>);

const FIRST: Duration = Duration::from_secs(5); // lets the toast page load
const EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// Checks after launch and then every 6 hours. A failed check (offline, no release) waits for the next turn.
pub fn spawn_check(app: AppHandle) {
    std::thread::spawn(move || {
        let mut offered = None;
        std::thread::sleep(FIRST);
        loop {
            match tauri::async_runtime::block_on(check_update(app.clone())) {
                Ok(Some(version)) if is_new(&mut offered, &version) => {
                    if let Err(e) = toast::show_update(&app, &version) {
                        eprintln!("update toast failed: {e}");
                        offered = None;
                    }
                }
                Ok(_) => {}
                Err(e) => eprintln!("update check failed: {e}"),
            }
            std::thread::sleep(EVERY);
        }
    });
}

/// One toast per version per run.
fn is_new(offered: &mut Option<String>, version: &str) -> bool {
    offered.replace(version.to_string()).as_deref() != Some(version)
}

/// Returns the newer version, if any, and keeps it for `install_update`.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    let handle = app.clone();
    // Windows ends the process inside install, without RunEvent::Exit, so the counts are saved here.
    let updater = app
        .updater_builder()
        .on_before_exit(move || crate::user_stop(&handle.state::<crate::AppState>()));
    let update = updater
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;
    let version = update.as_ref().map(|u| u.version.clone());
    *app.state::<Pending>().0.lock().unwrap() = update;
    Ok(version)
}

/// Downloads, verifies the signature, installs and restarts. `request_restart` so the counts are saved first.
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    let update = app
        .state::<Pending>()
        .0
        .lock()
        .unwrap()
        .clone()
        .ok_or("no update is waiting")?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_same_version_is_offered_once() {
        let mut offered = None;
        assert!(is_new(&mut offered, "1.1.0"));
        assert!(!is_new(&mut offered, "1.1.0"));
        assert!(is_new(&mut offered, "1.2.0"));
    }
}
