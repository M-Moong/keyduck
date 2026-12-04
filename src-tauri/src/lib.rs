mod db;
mod input;
mod stats;
mod tracker;

use std::sync::{Arc, Mutex};

use rusqlite::Connection;
use serde::Serialize;
use stats::{summarize, DashboardTotals};
use tauri::{Manager, State};

pub struct AppState {
    db: Arc<Mutex<Connection>>,
    tracker: Mutex<Option<tracker::Tracker>>,
}

#[derive(Serialize)]
pub struct Dashboard {
    running: bool,
    #[serde(flatten)]
    totals: DashboardTotals,
    hourly: [u64; 24],
}

#[tauri::command]
async fn start_tracking(state: State<'_, AppState>) -> Result<(), String> {
    let mut tracker = state.tracker.lock().unwrap();
    if tracker.is_none() {
        *tracker = Some(tracker::start(state.db.clone())?);
    }
    Ok(())
}

#[tauri::command]
async fn stop_tracking(state: State<'_, AppState>) -> Result<(), String> {
    let running = state.tracker.lock().unwrap().take();
    if let Some(t) = running {
        t.stop();
    }
    Ok(())
}

#[tauri::command]
async fn get_dashboard(state: State<'_, AppState>) -> Result<Dashboard, String> {
    let (date, _) = db::local_now();
    let rows = {
        let conn = state.db.lock().unwrap();
        db::day_rows(&conn, &date).map_err(|e| e.to_string())?
    };
    let summary = summarize(&rows);
    Ok(Dashboard {
        running: state.tracker.lock().unwrap().is_some(),
        totals: (&summary.total).into(),
        hourly: summary.hourly,
    })
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = db::open(dir.join("desktrace.sqlite"))?;
            app.manage(AppState {
                db: Arc::new(Mutex::new(conn)),
                tracker: Mutex::new(None),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![start_tracking, stop_tracking, get_dashboard])
        .run(tauri::generate_context!())
        .expect("error while running Desktrace");
}
