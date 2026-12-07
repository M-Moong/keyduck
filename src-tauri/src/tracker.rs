//! Start/stop lifecycle. Input events accumulate in `pending` and are flushed to SQLite every few seconds.

use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use rusqlite::Connection;

use crate::{db, input, stats::Pending};

const FLUSH_EVERY: Duration = Duration::from_secs(5);

pub struct Tracker {
    listener: input::Listener,
    flusher_stop: mpsc::Sender<()>,
    flusher: JoinHandle<()>,
}

pub fn start(db: Arc<Mutex<Connection>>, pending: Arc<Pending>) -> Result<Tracker, String> {
    let listener = input::start(pending.clone())?;
    let (stop_tx, stop_rx) = mpsc::channel::<()>();
    let flusher = std::thread::spawn(move || loop {
        let stopping = !matches!(stop_rx.recv_timeout(FLUSH_EVERY), Err(RecvTimeoutError::Timeout));
        flush(&pending, &db);
        if stopping {
            break;
        }
    });
    Ok(Tracker { listener, flusher_stop: stop_tx, flusher })
}

impl Tracker {
    pub fn stop(self) {
        let Tracker { listener, flusher_stop, flusher } = self;
        listener.stop();
        // Dropping the sender wakes the flusher for one last flush, then it exits.
        drop(flusher_stop);
        let _ = flusher.join();
    }
}

/// Runs under the db lock, so `today_summary` never sees counts half moved from pending to the db.
fn flush(pending: &Pending, db: &Mutex<Connection>) {
    let conn = db.lock().unwrap();
    let delta = pending.take();
    if delta.is_empty() {
        return;
    }
    let (date, hour) = db::local_now();
    if let Err(e) = db::add(&conn, &date, hour, &delta) {
        eprintln!("failed to save counts, keeping them for next flush: {e}");
        pending.put_back(&delta);
    }
}
