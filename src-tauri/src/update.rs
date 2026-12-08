//! Update check at launch: a newer GitHub release shows the toast with an install button.

use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::toast;

/// The update the toast offers, kept until the install button is pressed.
#[derive(Default)]
pub struct Pending(Mutex<Option<Update>>);

/// Checks once, a little after launch so the toast page has loaded. A failed check (offline, no release) is only logged.
pub fn spawn_check(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio_sleep().await;
        match check_update(app.clone()).await {
            Ok(Some(version)) => {
                if let Err(e) = toast::show_update(&app, &version) {
                    eprintln!("update toast failed: {e}");
                }
            }
            Ok(None) => {}
            Err(e) => eprintln!("update check failed: {e}"),
        }
    });
}

/// Returns the newer version, if any, and keeps it for `install_update`.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    let version = update.as_ref().map(|u| u.version.clone());
    *app.state::<Pending>().0.lock().unwrap() = update;
    Ok(version)
}

async fn tokio_sleep() {
    let _ = tauri::async_runtime::spawn_blocking(|| std::thread::sleep(Duration::from_secs(5))).await;
}

/// Downloads, verifies the signature, installs and restarts. `request_restart` so the counts are saved first.
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    let update = app.state::<Pending>().0.lock().unwrap().clone().ok_or("no update is waiting")?;
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    app.request_restart();
    Ok(())
}
